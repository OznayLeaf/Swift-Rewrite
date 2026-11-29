/**
 * Audit of the reference app's external resolver adapters (Task 3).
 *
 *   node scripts/reference-audit.mjs
 *
 * The reference port (reference/engine/resolvers/index.cjs) registers adapters
 * whose implementations live in a vendored TMDB-Embed-API checkout that is not
 * part of this repository. This script judges what *is* committed — the adapter
 * registry and its evaluation harness — with exactly the rules `core/build.mjs`
 * applies to the CinePro providers (core/audit.mjs), and reports, per adapter,
 * whether its implementation is even present to audit.
 *
 * Read-only: nothing here is added to the bundle.
 */
import fs from 'node:fs';
import path from 'node:path';

import { auditImports, auditRequires } from '../core/audit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const RESOLVERS = path.join(ROOT, 'reference', 'engine', 'resolvers');
const OUT = path.join(ROOT, 'core', 'out', 'reference-audit.json');

const files = fs
    .readdirSync(RESOLVERS)
    .filter((name) => name.endsWith('.cjs'))
    .sort();

const fileResults = [];
for (const name of files) {
    const file = path.join(RESOLVERS, name);
    const source = fs.readFileSync(file, 'utf8');
    const esm = auditImports(source, name);
    const cjs = auditRequires(source, name);
    fileResults.push({
        file: name,
        bytes: source.length,
        esmReasons: [...new Set(esm)],
        cjsReasons: [...new Set(cjs)],
        pass: esm.length === 0 && cjs.length === 0,
    });
}

/** The adapter registry: id -> vendored module + exported loader. */
const registry = fs.readFileSync(path.join(RESOLVERS, 'index.cjs'), 'utf8');
const blockRe = /id:\s*'([^']+)',[\s\S]{0,1200}?require\('([^']+)'\)\.([A-Za-z0-9_]+)/g;
const adapters = [];
/**
 * The reference app resolves the adapters from reference/engine/.vendor/, which is
 * a gitignored checkout and therefore not in this repository (reference/ is
 * read-only material). For measurement the same upstream repository is checked
 * out under core/.vendor/ instead, so both locations are accepted.
 */
function implementationPath(id, specifier) {
    const candidates = [
        path.resolve(RESOLVERS, specifier),
        path.join(ROOT, 'core', '.vendor', 'tmdb-embed-api', 'providers', `${id}.js`),
    ];
    return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

for (const match of registry.matchAll(blockRe)) {
    const [, id, specifier, exportName] = match;
    const found = implementationPath(id, specifier);
    adapters.push({
        id,
        module: specifier,
        exportName,
        implementationPresent: found !== null,
        path:
            found === null
                ? path.relative(ROOT, path.resolve(RESOLVERS, specifier)).replace(/\\/g, '/')
                : path.relative(ROOT, found).replace(/\\/g, '/'),
    });
}

const present = adapters.filter((adapter) => adapter.implementationPresent);

// The implementations themselves (a gitignored checkout, never committed).
// Audited when present so the per-adapter verdict is measured, not guessed.
for (const adapter of adapters) {
    if (!adapter.implementationPresent) {
        adapter.audit = { state: 'absent', reasons: [] };
        continue;
    }
    const file = implementationPath(adapter.id, adapter.module);
    const source = fs.readFileSync(file, 'utf8');
    const reasons = [...new Set([...auditImports(source, adapter.id), ...auditRequires(source, adapter.id)])];
    adapter.audit = { state: reasons.length === 0 ? 'pass' : 'fail', reasons };
}

const auditable = adapters.filter((adapter) => adapter.audit.state !== 'absent');
const passing = auditable.filter((adapter) => adapter.audit.state === 'pass');

const report = {
    generatedAt: new Date().toISOString(),
    allowlist: 'core/audit.mjs (ALLOWED_BARE + BANNED, same as core/build.mjs)',
    files: fileResults,
    adapters,
    summary: {
        committedFiles: files.length,
        filesPassing: fileResults.filter((file) => file.pass).length,
        adaptersRegistered: adapters.length,
        adaptersWithImplementation: present.length,
        adaptersAuditable: auditable.length,
        adaptersPassing: passing.length,
    },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);

console.log('=== committed resolver files ===');
for (const file of fileResults) {
    console.log(`${file.pass ? 'PASS' : 'FAIL'}  ${file.file} (${file.bytes} B)`);
    for (const reason of file.esmReasons) console.log(`      esm: ${reason}`);
    for (const reason of file.cjsReasons) console.log(`      cjs: ${reason}`);
}
console.log('\n=== adapters ===');
for (const adapter of adapters) {
    const state = adapter.audit.state === 'pass' ? 'PASS  ' : adapter.audit.state === 'fail' ? 'FAIL  ' : 'ABSENT';
    console.log(`${state}  ${adapter.id.padEnd(14)} ${adapter.exportName.padEnd(26)} ${adapter.module}`);
    for (const reason of adapter.audit.reasons) console.log(`        ${reason}`);
}
console.log(
    `\nregistered ${adapters.length}, implementation present ${present.length}, auditable ${auditable.length}, passing the allowlist ${passing.length}`,
);
console.log(`wrote ${path.relative(ROOT, OUT)}`);
