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
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const CORE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(CORE_DIR, '..');
const VENDOR_DIR = path.join(CORE_DIR, '.vendor', 'core');
const BUILD_DIR = path.join(CORE_DIR, '.build');
const OUT_DIR = path.join(CORE_DIR, 'out');

const CINEPRO_REPO = 'https://github.com/cinepro-org/core.git';
const CINEPRO_COMMIT = '98ba005f75d2675877774f5a676b3bc1c4150c27';
const FRAMEWORK_RANGE = '^1.1.19';

const log = (...args) => console.log('[core]', ...args);

/** Imports a portable provider may use. Anything else fails the audit. */
const ALLOWED_BARE = new Set(['@omss/framework', 'crypto', 'crypto-js', 'cheerio/slim']);

/** Node-only or server-only surface that must never reach the bundle. */
const BANNED = [
    { rule: 'fs', re: /from\s+['"](node:)?fs(\/promises)?['"]/ },
    { rule: 'net/tls/dns', re: /from\s+['"](node:)?(net|tls|dns|http|https|http2)['"]/ },
    { rule: 'child_process', re: /from\s+['"](node:)?child_process['"]|require\(['"]child_process['"]\)/ },
    { rule: 'worker_threads', re: /worker_threads/ },
    { rule: 'zlib/stream/os/path/vm', re: /from\s+['"](node:)?(zlib|stream|os|path|vm|cluster|dgram)['"]/ },
    { rule: 'dotenv', re: /from\s+['"]dotenv['"]/ },
    { rule: 'fastify', re: /from\s+['"]fastify['"]|@fastify\// },
    { rule: 'ioredis', re: /from\s+['"]ioredis['"]/ },
    { rule: 'cheerio (full)', re: /from\s+['"]cheerio['"]/ },
    { rule: 'browser automation', re: /puppeteer|playwright|selenium|jsdom/i },
    { rule: 'native addon', re: /\.node['"]|node-gyp|binding\.gyp/ },
];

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
    const reasons = [];
    const importRe = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;
    for (const match of source.matchAll(importRe)) {
        const specifier = match[1];
        if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
        if (ALLOWED_BARE.has(specifier)) continue;
        reasons.push(`imports '${specifier}' in ${path.relative(VENDOR_DIR, file)}`);
    }
    for (const { rule, re } of BANNED) {
        if (re.test(source)) reasons.push(`${rule} in ${path.relative(VENDOR_DIR, file)}`);
    }
    return reasons;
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

async function writeProviderBarrel(active) {
    await fsp.mkdir(BUILD_DIR, { recursive: true });
    const imports = active.map((provider, index) => {
        const file = provider.file.replace(/\\/g, '/');
        return `import { ${provider.className} as P${index} } from ${JSON.stringify(file)};`;
    });
    const list = active.map((_, index) => `P${index}`).join(', ');
    const body = [
        '// Generated by core/build.mjs — do not edit.',
        '// CinePro discovers providers by scanning a directory, which cannot work in a',
        '// single-file bundle, so the audited set is imported statically.',
        ...imports,
        '',
        `export const providerClasses = [${list}];`,
        '',
    ].join('\n');
    const barrel = path.join(BUILD_DIR, 'providers.generated.ts');
    await fsp.writeFile(barrel, body);
    return barrel;
}

async function main() {
    const frameworkVersion = await ensureVendor();
    const providers = await discoverProviders();
    const active = providers.filter((provider) => provider.reasons.length === 0);
    const excluded = providers.filter((provider) => provider.reasons.length > 0);

    for (const provider of excluded) {
        log(`EXCLUDED ${provider.id}: ${provider.reasons.join('; ')}`);
    }
    log(`providers: ${active.length} active, ${excluded.length} excluded of ${providers.length}`);

    await writeProviderBarrel(active);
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

    const manifest = active.map((provider) => ({
        id: provider.id,
        name: provider.className,
        baseUrl: provider.baseUrl,
        supportsMovie: provider.supportsMovie,
        supportsTv: provider.supportsTv,
        headers: provider.headers,
        crypto: provider.crypto,
        status: { android: 'untested', web: 'untested' },
    }));
    await fsp.writeFile(
        path.join(OUT_DIR, 'providers.manifest.json'),
        `${JSON.stringify({ cinepro: CINEPRO_COMMIT, framework: frameworkVersion, providers: manifest }, null, 2)}\n`,
    );

    log(`bundle: ${(bundle.length / 1024).toFixed(1)} KiB -> ${path.relative(ROOT, outfile)}`);
    log(`active providers (${active.length}): ${active.map((p) => p.id).join(', ')}`);
    log('done');
}

main().catch((error) => {
    console.error('[core] FAILED:', error?.message ?? error);
    process.exit(1);
});
