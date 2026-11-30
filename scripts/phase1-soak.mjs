/**
 * Phase 1 leak check (architecture.md 22.4): 200 tab switches, 40 window resizes
 * and 40 sheet open/close cycles, then compare live listeners on `window` and
 * `document`, the JS heap after a forced GC, and the history length.
 *
 *   node scripts/phase1-soak.mjs
 *
 * Exits 1 when a listener leaked or the history grew.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const SWITCHES = 200;
const RESIZES = 40;
const SHEETS = 40;

const results = [];
function check(name, pass, detail = '') {
    results.push({ name, pass });
    console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function loadPlaywright() {
    const entry = path.join(PLAYWRIGHT_DIR, 'node_modules', 'playwright', 'index.mjs');
    if (!fs.existsSync(entry)) throw new Error(`Playwright is not installed at ${PLAYWRIGHT_DIR}`);
    return import(`file://${entry.replace(/\\/g, '/')}`);
}

async function main() {
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch({ channel: process.env.SWIFT_CHROME_CHANNEL ?? 'chrome' });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

    // Count only listeners the app puts on window/document: the classic leak.
    await context.addInitScript(() => {
        const live = new Map();
        const key = (type, fn) => `${type}:${typeof fn === 'function' ? fn.toString().slice(0, 40) : String(fn)}`;
        const add = EventTarget.prototype.addEventListener;
        const remove = EventTarget.prototype.removeEventListener;
        EventTarget.prototype.addEventListener = function (type, fn, options) {
            if (this === window || this === document) {
                const id = key(type, fn);
                if (!live.has(id)) live.set(id, { type, count: 0 });
                live.get(id).count += 1;
            }
            return add.call(this, type, fn, options);
        };
        EventTarget.prototype.removeEventListener = function (type, fn, options) {
            if (this === window || this === document) {
                const id = key(type, fn);
                const entry = live.get(id);
                if (entry) entry.count = Math.max(0, entry.count - 1);
            }
            return remove.call(this, type, fn, options);
        };
        window.__liveListeners = () => {
            const byType = {};
            for (const entry of live.values()) byType[entry.type] = (byType[entry.type] ?? 0) + entry.count;
            return byType;
        };
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="shell"]', { timeout: 120_000 });
    await page.waitForTimeout(1200);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const heapMb = async () => {
        await cdp.send('HeapProfiler.collectGarbage').catch(() => undefined);
        const { metrics } = await cdp.send('Performance.getMetrics');
        const value = metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0;
        return Math.round((value / 1024 / 1024) * 10) / 10;
    };

    // Warm up: mount every tab and the sheet once, so the baseline is the steady
    // state and not "half the app has not been visited yet".
    for (const tab of ['discover', 'settings', 'home']) {
        await page.locator(`[data-testid="tab-${tab}"]`).first().click();
        await page.waitForTimeout(200);
    }
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-testid="tab-discover"]').first().click();
    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);

    const listenersBefore = await page.evaluate(() => window.__liveListeners());
    const heapBefore = await heapMb();
    const historyBefore = await page.evaluate(() => history.length);

    const started = Date.now();
    for (let i = 0; i < SWITCHES; i += 1) {
        await page.evaluate(() => {
            document
                .querySelector('[data-testid="tab-discover"]')
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            document
                .querySelector('[data-testid="tab-home"]')
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
    }
    for (let i = 0; i < RESIZES; i += 1) {
        await page.setViewportSize({ width: i % 2 === 0 ? 390 : 1280, height: 844 });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (let i = 0; i < SHEETS; i += 1) {
        await page.evaluate(() => {
            document
                .querySelector('[data-testid="tab-discover"]')
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        await page.locator('[data-testid="discover-filter"]').click({ force: true });
        await page.waitForTimeout(60);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
        await page.evaluate(() => {
            document
                .querySelector('[data-testid="tab-home"]')
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
    }
    await page.waitForTimeout(1500);

    const listenersAfter = await page.evaluate(() => window.__liveListeners());
    const heapAfter = await heapMb();
    const historyAfter = await page.evaluate(() => history.length);
    const seconds = Math.round((Date.now() - started) / 1000);

    const types = [...new Set([...Object.keys(listenersBefore), ...Object.keys(listenersAfter)])].sort();
    const leaked = types.filter((type) => (listenersAfter[type] ?? 0) > (listenersBefore[type] ?? 0));

    console.log(
        `\n[soak] ${SWITCHES} tab switches, ${RESIZES} resizes, ${SHEETS} sheets in ${seconds}s\n` +
            `  listeners ${JSON.stringify(listenersBefore)} → ${JSON.stringify(listenersAfter)}\n` +
            `  heap after GC ${heapBefore} MB → ${heapAfter} MB\n` +
            `  history ${historyBefore} → ${historyAfter}\n`,
    );
    check('no window/document listener leaked', leaked.length === 0, leaked.join(', ') || 'stable');
    check('the heap did not grow across the run', heapAfter - heapBefore < 6, `${heapBefore} → ${heapAfter} MB`);
    check(
        'the history did not grow with tab switches or sheets',
        historyAfter === historyBefore,
        `${historyBefore} → ${historyAfter}`,
    );
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

    await browser.close();
    const failed = results.filter((result) => !result.pass);
    console.log(`\n[phase1-soak] ${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length > 0) process.exit(1);
}

main().catch((error) => {
    console.error('[phase1-soak] fatal', error);
    process.exit(1);
});
