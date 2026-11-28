/**
 * Builds the portable CinePro core (architecture.md 16.3).
 *
 *   node core/build.mjs
 *
 * Steps: vendor the pinned CinePro commit -> audit every provider for anything a
 * JS runtime cannot do -> generate a static provider barrel (the bundle cannot
 * scan directories) -> bundle with esbuild against the shims -> post-build
 * checks -> write core/out/swift-core.js, providers.manifest.json and a
 * package.json marking the folder as ESM (so Node can import the bundle).
 *
 * Any audit failure or unmet post-build check fails the build.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

// Audit rules live in core/audit.mjs so the reference-adapter audit
// (scripts/reference-audit.mjs) is judged by exactly the same allowlist.
import { auditImports as auditSource } from './audit.mjs';

const CORE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(CORE_DIR, '..');
const VENDOR_DIR = path.join(CORE_DIR, '.vendor', 'core');
const BUILD_DIR = path.join(CORE_DIR, '.build');
const OUT_DIR = path.join(CORE_DIR, 'out');
const ADAPTERS_DIR = path.join(CORE_DIR, 'adapters');
const REFERENCE_PROVIDER = path.join(CORE_DIR, 'providers', 'reference.js');

const CINEPRO_REPO = 'https://github.com/cinepro-org/core.git';
const CINEPRO_COMMIT = '98ba005f75d2675877774f5a676b3bc1c4150c27';
const FRAMEWORK_RANGE = '^1.1.19';

const log = (...args) => console.log('[core]', ...args);

async function listFiles(dir) {
    const out = [];
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...(await listFiles(full)));
        else out.push(full);
    }
    return out;
}

function run(command, args, cwd) {
    log(`$ ${command} ${args.join(' ')}`);
    execFileSync(command, args, { cwd, stdio: 'inherit' });
}

async function ensureVendor() {
    if (!fs.existsSync(path.join(VENDOR_DIR, '.git'))) {
        log(`cloning CinePro Core (pinned ${CINEPRO_COMMIT.slice(0, 8)})`);
        await fsp.mkdir(path.dirname(VENDOR_DIR), { recursive: true });
        run('git', ['clone', '--no-checkout', CINEPRO_REPO, VENDOR_DIR], CORE_DIR);
        run('git', ['checkout', '--detach', CINEPRO_COMMIT], VENDOR_DIR);
    }
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: VENDOR_DIR }).toString().trim();
    if (head !== CINEPRO_COMMIT) {
        throw new Error(
            `vendored CinePro is at ${head}, expected ${CINEPRO_COMMIT}. Delete core/.vendor/core and rebuild.`,
        );
    }
    if (!fs.existsSync(path.join(VENDOR_DIR, 'node_modules'))) {
        log('installing vendored dependencies');
        run('npm', ['ci', '--no-audit', '--no-fund'], VENDOR_DIR);
    }
    const frameworkPkg = JSON.parse(
        await fsp.readFile(path.join(VENDOR_DIR, 'node_modules', '@omss', 'framework', 'package.json'), 'utf8'),
    );
    log(`@omss/framework ${frameworkPkg.version} (upstream declares ${FRAMEWORK_RANGE})`);
    return frameworkPkg.version;
}

function auditImports(source, file) {
    return auditSource(source, path.relative(VENDOR_DIR, file));
}

async function discoverProviders() {
    const providersDir = path.join(VENDOR_DIR, 'src', 'providers');
    const entries = await fsp.readdir(providersDir, { withFileTypes: true });
    const providers = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(providersDir, entry.name);
        const mainFile = path.join(dir, `${entry.name}.ts`);
        if (!fs.existsSync(mainFile)) continue;
        const main = await fsp.readFile(mainFile, 'utf8');
        const classMatch = main.match(/export\s+class\s+(\w+)\s+extends\s+BaseProvider/);
        if (!classMatch) continue;

        const reasons = new Set();
        const headerNames = new Set();
        const crypto = new Set();
        for (const file of await listFiles(dir)) {
            if (!/\.(ts|js)$/.test(file)) continue;
            const source = await fsp.readFile(file, 'utf8');
            for (const reason of auditImports(source, file)) reasons.add(reason);
            for (const m of source.matchAll(/['"](user-agent|referer|origin|cookie|x-requested-with|sec-fetch-[a-z]+)['"]/gi)) {
                headerNames.add(m[1].toLowerCase());
            }
            for (const m of source.matchAll(/createDecipheriv\(\s*['"]([a-z0-9-]+)['"]/gi)) crypto.add(m[1]);
            for (const m of source.matchAll(/(AES-CBC|AES-GCM|PBKDF2|HMAC|SHA-256|SHA-512)/g)) crypto.add(m[1].toLowerCase());
        }

        providers.push({
            id: entry.name,
            className: classMatch[1],
            file: mainFile,
            baseUrl: main.match(/BASE_URL\s*=\s*['"`]([^'"`]+)['"`]/)?.[1] ?? null,
            supportsMovie: /supportedContentTypes:\s*\[[^\]]*'movies'/s.test(main),
            supportsTv: /supportedContentTypes:\s*\[[^\]]*'tv'/s.test(main),
            headers: [...headerNames].sort(),
            crypto: [...crypto].sort(),
            reasons: [...reasons],
        });
    }
    return providers.sort((a, b) => a.id.localeCompare(b.id));
}

async function writeProviderBarrel(active, adapters) {
    await fsp.mkdir(BUILD_DIR, { recursive: true });
    const imports = active.map((provider, index) => {
        const file = provider.file.replace(/\\/g, '/');
        return `import { ${provider.className} as P${index} } from ${JSON.stringify(file)};`;
    });
    // The reference adapters are registered by core/adapters/index.js and wrapped
    // in one BaseProvider each, so the engine sees one provider per adapter.
    const adapterImports = adapters.map((adapter, index) => {
        const file = path.join(ADAPTERS_DIR, `${adapter.id}.js`).replace(/\\/g, '/');
        return `import { ${adapter.exportName} as A${index} } from ${JSON.stringify(file)};`;
    });
    const referenceImport = adapters.length > 0
        ? [
              `import { makeReferenceProvider } from ${JSON.stringify(REFERENCE_PROVIDER.replace(/\\/g, '/'))};`,
              ...adapterImports,
              '',
              ...adapters.map(
                  (adapter, index) =>
                      `const R${index} = makeReferenceProvider({ id: ${JSON.stringify(adapter.id)}, name: ${JSON.stringify(adapter.name)}, weight: ${adapter.weight}, fn: A${index} });`,
              ),
          ]
        : [];
    const list = [
        ...active.map((_, index) => `P${index}`),
        ...adapters.map((_, index) => `R${index}`),
    ].join(', ');
    const body = [
        '// Generated by core/build.mjs — do not edit.',
        '// CinePro discovers providers by scanning a directory, which cannot work in a',
        '// single-file bundle, so the audited set is imported statically. The reference',
        '// adapters are appended the same way, one wrapper class per adapter.',
        ...imports,
        ...referenceImport,
        '',
        `export const providerClasses = [${list}];`,
        '',
    ].join('\n');
    const barrel = path.join(BUILD_DIR, 'providers.generated.ts');
    await fsp.writeFile(barrel, body);
    return barrel;
}

/**
 * The reference adapters and their wrapper are judged by exactly the rules the
 * CinePro providers are (core/audit.mjs). A failing file fails the build: the
 * point of the rewrite was that they pass, so silently shipping one that does not
 * would hide a regression.
 */
async function auditAdapters() {
    const files = [REFERENCE_PROVIDER, ...(await listFiles(ADAPTERS_DIR)).filter((file) => file.endsWith('.js'))];
    const failures = [];
    for (const file of files) {
        const source = await fsp.readFile(file, 'utf8');
        for (const reason of auditSource(source, path.relative(ROOT, file))) failures.push(reason);
    }
    return { count: files.length, failures };
}

async function main() {
    const frameworkVersion = await ensureVendor();
    const providers = await discoverProviders();
    const active = providers.filter((provider) => provider.reasons.length === 0);
    const excluded = providers.filter((provider) => provider.reasons.length > 0);

    for (const provider of excluded) {
        log(`EXCLUDED ${provider.id}: ${provider.reasons.join('; ')}`);
    }
    log(`cinepro providers: ${active.length} active, ${excluded.length} excluded of ${providers.length}`);

    const adapterAudit = await auditAdapters();
    if (adapterAudit.failures.length > 0) {
        throw new Error(`reference adapters failed the audit: ${adapterAudit.failures.join('; ')}`);
    }

    const { ADAPTERS } = await import(pathToFileURL(path.join(ADAPTERS_DIR, 'index.js')).href);
    const adapters = ADAPTERS.filter((adapter) => !adapter.dead).map((adapter) => ({
        id: adapter.id,
        name: adapter.name,
        weight: adapter.weight,
        exportName: `get${adapter.name}Streams`.replace(/[^A-Za-z0-9]/g, ''),
    }));
    // The export name is fixed per adapter: it is the name each module exports.
    const exports = {
        '4khdhub': 'get4KHDHubStreams',
        castletv: 'getCastletvStreams',
        dahmermovies: 'getDahmermoviesStreams',
        hdghartv: 'getHdghartvStreams',
        onetouchtv: 'getOnetouchtvStreams',
        streamflix: 'getStreamflixStreams',
        vaplayer: 'getVaplayerStreams',
        videasy: 'getVideasyStreams',
        vidlink: 'getVidlinkStreams',
        vixsrc: 'getVixsrcStreams',
        zxcstreams: 'getZxcstreamsStreams',
    };
    for (const adapter of adapters) adapter.exportName = exports[adapter.id] ?? adapter.exportName;
    const dead = ADAPTERS.filter((adapter) => adapter.dead);
    log(`reference adapters: ${adapters.length} in the bundle, ${dead.length} dead (${adapterAudit.count} files audited)`);
    for (const adapter of dead) log(`DEAD ${adapter.id}: ${adapter.dead}`);

    await writeProviderBarrel(active, adapters);
    await fsp.mkdir(OUT_DIR, { recursive: true });

    const outfile = path.join(OUT_DIR, 'swift-core.js');
    await esbuild.build({
        entryPoints: [path.join(CORE_DIR, 'entry.ts')],
        outfile,
        bundle: true,
        format: 'esm',
        target: ['es2020'],
        platform: 'neutral',
        mainFields: ['module', 'main'],
        conditions: ['import', 'module', 'default'],
        minify: true,
        legalComments: 'none',
        logLevel: 'warning',
        nodePaths: [path.join(VENDOR_DIR, 'node_modules')],
        alias: {
            '@omss/framework': path.join(CORE_DIR, 'shims', 'omss-framework.ts'),
            crypto: path.join(CORE_DIR, 'shims', 'node-crypto.ts'),
        },
        inject: [path.join(CORE_DIR, 'shims', 'globals.ts')],
        define: {
            'process.env.NODE_ENV': '"production"',
        },
        banner: {
            js: '/* Swift portable CinePro core — generated by core/build.mjs, do not edit. */',
        },
    });

    const bundle = await fsp.readFile(outfile);
    const text = bundle.toString('utf8');
    const postChecks = {
        no_fastify: !/fastify/i.test(text),
        no_ioredis: !/ioredis/i.test(text),
        no_child_process: !/child_process/.test(text),
        no_node_fs: !/require\(["']fs["']\)/.test(text),
        exports_providers: /providerClasses/.test(text),
        exports_probe: /probeProviders/.test(text),
        no_source_maps: !/sourceMappingURL/.test(text),
    };
    const failed = Object.entries(postChecks).filter(([, ok]) => !ok).map(([name]) => name);
    if (failed.length > 0) {
        throw new Error(`bundle failed post-build checks: ${failed.join(', ')}`);
    }

    // Node imports the bundle directly for the baseline matrix run.
    await fsp.writeFile(path.join(OUT_DIR, 'package.json'), `${JSON.stringify({ type: 'module' }, null, 2)}\n`);

    const manifest = [
        ...active.map((provider) => ({
            id: provider.id,
            name: provider.className,
            source: 'cinepro',
            baseUrl: provider.baseUrl,
            supportsMovie: provider.supportsMovie,
            supportsTv: provider.supportsTv,
            headers: provider.headers,
            crypto: provider.crypto,
            status: { android: 'untested', web: 'untested' },
        })),
        ...adapters.map((adapter) => ({
            id: `ref-${adapter.id}`,
            name: adapter.name,
            source: 'reference',
            baseUrl: null,
            supportsMovie: true,
            supportsTv: true,
            headers: [],
            crypto: [],
            status: { android: 'untested', web: 'untested' },
        })),
    ];
    await fsp.writeFile(
        path.join(OUT_DIR, 'providers.manifest.json'),
        `${JSON.stringify(
            {
                cinepro: CINEPRO_COMMIT,
                framework: frameworkVersion,
                deadAdapters: dead.map((adapter) => ({ id: `ref-${adapter.id}`, reason: adapter.dead })),
                providers: manifest,
            },
            null,
            2,
        )}\n`,
    );

    log(`bundle: ${(bundle.length / 1024).toFixed(1)} KiB -> ${path.relative(ROOT, outfile)}`);
    log(`active providers (${manifest.length}): cinepro ${active.length} + reference ${adapters.length}`);
    log('done');
}

main().catch((error) => {
    console.error('[core] FAILED:', error?.message ?? error);
    process.exit(1);
});
