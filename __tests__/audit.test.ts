import { auditImports, auditRequires } from '../core/audit.mjs';

/**
 * The audit is the gate that keeps a provider from importing something a phone or
 * a browser cannot run. Both audits are tested with the same cases, because the
 * reference adapters are CommonJS and the ES-import rule cannot see `require`.
 */

describe('auditImports', () => {
    it('accepts the portable allowlist', () => {
        const source = `
            import { BaseProvider } from '@omss/framework';
            import CryptoJS from 'crypto-js';
            import { request } from './http.js';
        `;
        expect(auditImports(source, 'ok.ts')).toEqual([]);
    });

    it('rejects fs, https, child_process and a native addon', () => {
        expect(auditImports("import fs from 'fs';", 'a.ts')).toContain("imports 'fs' in a.ts");
        expect(auditImports("import https from 'node:https';", 'b.ts')).toContain('net/tls/dns in b.ts');
        expect(auditImports("require('child_process')", 'c.ts')).toContain('child_process in c.ts');
        expect(auditImports("import x from './binding.node';", 'd.ts')).toContain('native addon in d.ts');
    });

    it('rejects browser automation and the full cheerio build', () => {
        expect(auditImports("import { chromium } from 'playwright';", 'e.ts').join(' ')).toMatch(/browser automation/);
        expect(auditImports("import * as cheerio from 'cheerio';", 'f.ts')).toContain('cheerio (full) in f.ts');
    });

    it('ignores relative and absolute specifiers', () => {
        expect(auditImports("import x from './local.js'; import y from '/abs.js';", 'g.ts')).toEqual([]);
    });
});

describe('auditRequires', () => {
    it('accepts a relative require and the allowlist', () => {
        expect(auditRequires("const x = require('./lib.js'); const y = require('crypto-js');", 'ok.cjs')).toEqual([]);
    });

    it('rejects the server-only surface', () => {
        expect(auditRequires("require('https')", 'a.cjs')).toContain("requires 'https' in a.cjs");
        expect(auditRequires("require('axios')", 'b.cjs')).toContain("requires 'axios' in b.cjs");
        expect(auditRequires("require('node:fs/promises')", 'c.cjs')).toContain("requires 'node:fs/promises' in c.cjs");
    });
});

describe('the repository itself passes', () => {
    it('the rewritten adapters and the wrapper contain no banned import', async () => {
        // require, not import(): jest's CJS runtime rejects a dynamic import here.
        const fs = require('node:fs') as typeof import('node:fs');
        const path = require('node:path') as typeof import('node:path');
        const dir = path.join(process.cwd(), 'core', 'adapters');
        const files = [
            ...fs
                .readdirSync(dir)
                .filter((file) => file.endsWith('.js'))
                .map((file) => path.join(dir, file)),
            ...fs
                .readdirSync(path.join(dir, 'lib'))
                .filter((file) => file.endsWith('.js'))
                .map((file) => path.join(dir, 'lib', file)),
            path.join(process.cwd(), 'core', 'providers', 'reference.js'),
        ];

        const failures = files.flatMap((file) =>
            auditImports(fs.readFileSync(file, 'utf8'), path.relative(process.cwd(), file)),
        );
        expect(failures).toEqual([]);
    });
});
