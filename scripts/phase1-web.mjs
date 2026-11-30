/**
 * Phase 1 acceptance run (architecture.md 24, 25.7): four window sizes, live
 * breakpoint switching, browser Back/Forward, deep links and the in-page Back
 * order — measured in headless Chromium, with screenshots as evidence.
 *
 *   node scripts/phase1-web.mjs            # all checks + screenshots
 *   SWIFT_BASE=http://localhost:8082 node scripts/phase1-web.mjs
 *
 * Screenshots land in docs/phase1/. A failure exits 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'phase1');
const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const SIZES = [
    { name: '390x844', width: 390, height: 844, nav: 'tab-bar', bp: 'compact' },
    { name: '820x1180', width: 820, height: 1180, nav: 'side-nav', bp: 'medium', navWidth: 80 },
    { name: '1280x800', width: 1280, height: 800, nav: 'side-nav', bp: 'expanded', navWidth: 232 },
    { name: '1920x1080', width: 1920, height: 1080, nav: 'side-nav', bp: 'large', navWidth: 232 },
];

const PAGES = ['home', 'discover', 'settings'];
const results = [];

function check(name, pass, detail = '') {
    results.push({ name, pass, detail });
    console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function loadPlaywright() {
    const entry = path.join(PLAYWRIGHT_DIR, 'node_modules', 'playwright', 'index.mjs');
    if (!fs.existsSync(entry)) throw new Error(`Playwright is not installed at ${PLAYWRIGHT_DIR}`);
    return import(`file://${entry.replace(/\\/g, '/')}`);
}

async function waitForShell(page) {
    await page.waitForSelector('[data-testid="shell"]', { timeout: 120_000 });
}

async function goto(page, url) {
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitForShell(page);
}

async function visible(page, selector) {
    return (await page.locator(selector).count()) > 0 && (await page.locator(selector).first().isVisible());
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch({ channel: process.env.SWIFT_CHROME_CHANNEL ?? 'chrome' });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await context.newPage();

    const consoleErrors = [];
    page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(String(error)));

    console.log(`\n[sizes] ${BASE}`);
    for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await goto(page, '/');
        for (const tab of PAGES) {
            await page.locator(`[data-testid="tab-${tab}"]`).first().click();
            await page.waitForTimeout(320);
            await page.screenshot({ path: path.join(OUT_DIR, `${tab}-${size.name}.png`) });
        }
        const hasTabBar = await visible(page, '[data-testid="tab-bar"]');
        const hasSideNav = await visible(page, '[data-testid="side-nav"]');
        const expected = size.nav === 'tab-bar';
        let widthNote = '';
        if (!expected) {
            const box = await page.locator('[data-testid="side-nav"]').first().boundingBox();
            widthNote = `${Math.round(box?.width ?? 0)} px`;
            check(
                `${size.name}: side nav is ${size.navWidth} px`,
                Math.round(box?.width ?? 0) === size.navWidth,
                widthNote,
            );
        }
        check(
            `${size.name}: ${size.nav} present`,
            hasTabBar === expected && hasSideNav === !expected,
            `tabBar=${hasTabBar} sideNav=${hasSideNav}`,
        );
        // The active page is the only one on screen.
        const layers = await Promise.all(PAGES.map((tab) => visible(page, `[data-testid="layer-${tab}"]`)));
        check(
            `${size.name}: one page visible`,
            layers.filter(Boolean).length === 1,
            layers.map((on, i) => `${PAGES[i]}=${on}`).join(' '),
        );
    }

    console.log('\n[breakpoints switch live]');
    await page.setViewportSize({ width: 1024, height: 800 });
    await goto(page, '/');
    check('1024: sidebar', await visible(page, '[data-testid="side-nav"]'));
    await page.setViewportSize({ width: 600, height: 900 });
    await page.waitForTimeout(400);
    const mediumNav = await page.locator('[data-testid="side-nav"]').first().boundingBox();
    check(
        '600: rail, no reload',
        (await visible(page, '[data-testid="side-nav"]')) && Math.round(mediumNav?.width ?? 0) === 80,
    );
    await page.setViewportSize({ width: 599, height: 900 });
    await page.waitForTimeout(400);
    check('599: floating tab bar', await visible(page, '[data-testid="tab-bar"]'));
    await page.setViewportSize({ width: 1439, height: 900 });
    await page.waitForTimeout(400);
    const expandedNav = await page.locator('[data-testid="side-nav"]').first().boundingBox();
    check('1439: sidebar 232', Math.round(expandedNav?.width ?? 0) === 232);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(400);
    check(
        '1440: large sidebar 232',
        Math.round((await page.locator('[data-testid="side-nav"]').first().boundingBox())?.width ?? 0) === 232,
    );

    console.log('\n[history and deep links]');
    await page.setViewportSize({ width: 1280, height: 800 });
    await goto(page, '/discover');
    check(
        'deep link /discover',
        (await visible(page, '[data-testid="page-discover"]')) && new URL(page.url()).pathname === '/discover',
        page.url(),
    );

    const lengthBefore = await page.evaluate(() => history.length);
    await page.locator('[data-testid="tab-settings"]').first().click();
    await page.waitForTimeout(300);
    const lengthAfter = await page.evaluate(() => history.length);
    check(
        'a tab switch replaces the entry instead of stacking one',
        new URL(page.url()).pathname === '/settings' && lengthAfter === lengthBefore,
        `${page.url()} length ${lengthBefore} -> ${lengthAfter}`,
    );

    await goto(page, '/');
    await goto(page, '/discover');
    await page.goBack();
    await page.waitForTimeout(500);
    check(
        'browser Back returns to the previous page',
        new URL(page.url()).pathname === '/' && (await visible(page, '[data-testid="page-home"]')),
        page.url(),
    );

    await page.goForward();
    await page.waitForTimeout(500);
    check(
        'browser Forward returns to /discover',
        new URL(page.url()).pathname === '/discover' && (await visible(page, '[data-testid="page-discover"]')),
        page.url(),
    );

    await goto(page, '/movie/550');
    check(
        'deep link /movie/550 opens Detail',
        (await visible(page, '[data-testid="detail-stub"]')) && new URL(page.url()).pathname === '/movie/550',
        page.url(),
    );
    check('tab bar is not rendered under Detail', !(await visible(page, '[data-testid="tab-bar"]')));

    // The detail entry was pushed; its own Back button pops it instead of
    // replacing the URL (a replace left two entries pointing at the same path).
    const lengthAtDetail = await page.evaluate(() => history.length);
    await page.locator('[data-testid="detail-back"]').click();
    await page.waitForTimeout(500);
    check(
        'Detail Back lands on Home',
        new URL(page.url()).pathname === '/' && !(await visible(page, '[data-testid="detail-stub"]')),
        page.url(),
    );
    check(
        'Detail Back pops its history entry instead of stacking another',
        (await page.evaluate(() => history.length)) === lengthAtDetail,
        `${lengthAtDetail} → ${await page.evaluate(() => history.length)}`,
    );

    await goto(page, '/watch/tv/1399/1/1');
    check(
        'deep link /watch/tv/1399/1/1 opens the player',
        await visible(page, '[data-testid="player-stub"]'),
        page.url(),
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    check('Escape leaves the player', !(await visible(page, '[data-testid="player-stub"]')), page.url());
    check(
        'unknown path falls back to Home',
        await (async () => {
            await goto(page, '/nope');
            return new URL(page.url()).pathname === '/' && (await visible(page, '[data-testid="page-home"]'));
        })(),
    );

    console.log('\n[sheet + Back order on compact]');
    await page.setViewportSize({ width: 390, height: 844 });
    await goto(page, '/discover');
    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(500);
    check('filter button opens the sheet', await visible(page, '[data-testid="filter-sheet"]'));
    const closeButton = await page.evaluate(() => {
        // The scrim is also a labelled "Close" button; the X is the smallest one.
        const buttons = [
            ...document.querySelectorAll('[data-testid="filter-sheet"] [role="button"][aria-label="Close"]'),
        ];
        const boxes = buttons.map((button) => button.getBoundingClientRect());
        const smallest = boxes.sort((a, b) => a.width * a.height - b.width * b.height)[0];
        return smallest ? { w: Math.round(smallest.width), h: Math.round(smallest.height) } : null;
    });
    check('the sheet X keeps its 30 px look (44 via hitSlop)', closeButton?.w === 30, JSON.stringify(closeButton));
    await page.screenshot({ path: path.join(OUT_DIR, 'sheet-390x844.png') });

    // A tap on the scrim closes it too, and the page underneath stays.
    await page.mouse.click(195, 120);
    await page.waitForTimeout(1000);
    check('a tap on the scrim closes the sheet', !(await visible(page, '[data-testid="filter-sheet"]')));

    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    check(
        'Escape closes the sheet, page stays',
        !(await visible(page, '[data-testid="filter-sheet"]')) &&
            (await visible(page, '[data-testid="page-discover"]')),
    );

    console.log('\n[popover on a pointer-fine expanded window]');
    await page.setViewportSize({ width: 1280, height: 800 });
    await goto(page, '/discover');
    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(400);
    check('filter button opens the popover', await visible(page, '[data-testid="filter-popover"]'));
    await page.screenshot({ path: path.join(OUT_DIR, 'popover-1280x800.png') });
    await page.mouse.click(1200, 700);
    await page.waitForTimeout(400);
    check('a click outside closes the popover', !(await visible(page, '[data-testid="filter-popover"]')));

    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    check('Escape closes the popover', !(await visible(page, '[data-testid="filter-popover"]')));

    console.log('\n[keyboard]');
    await page.setViewportSize({ width: 1280, height: 800 });
    await goto(page, '/');

    // 25.5: the navigation is reachable before the page content.
    await page.evaluate(() => document.activeElement?.blur());
    const order = [];
    for (let i = 0; i < 5; i += 1) {
        await page.keyboard.press('Tab');
        order.push(
            await page.evaluate(() => {
                const el = document.activeElement;
                const style = el ? getComputedStyle(el) : null;
                return {
                    testid: el?.getAttribute('data-testid') ?? null,
                    outline: style ? `${style.outlineStyle} ${style.outlineWidth}` : '',
                    outlineColor: style?.outlineColor ?? '',
                };
            }),
        );
    }
    check(
        'Tab reaches the navigation first (25.5)',
        order[0]?.testid === 'tab-home' && order[3]?.testid === 'home-search',
        order.map((entry) => entry.testid).join(' → '),
    );
    check(
        'keyboard focus shows the 2 px accent ring',
        order[0]?.outline === 'solid 2px' && order[0]?.outlineColor === 'rgb(10, 132, 255)',
        `${order[0]?.outline} ${order[0]?.outlineColor}`,
    );

    // Enter activates a tab, Space activates a button.
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    check('Enter activates the focused tab', await visible(page, '[data-testid="page-home"]'));
    await page.locator('[data-testid="home-search"]').focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    check(
        'Space activates the search button',
        (await visible(page, '[data-testid="page-discover"]')) && new URL(page.url()).pathname === '/discover',
        page.url(),
    );

    // `/` opens Discover and focuses the field (25.5).
    await page.locator('[data-testid="tab-home"]').first().click();
    await page.waitForTimeout(300);
    await page.keyboard.press('/');
    await page.waitForTimeout(400);
    const slash = await page.evaluate(() => ({
        path: location.pathname,
        focused: document.activeElement?.getAttribute('data-testid') ?? null,
    }));
    check(
        '`/` opens Discover with the caret in the field',
        slash.path === '/discover' && slash.focused === 'discover-search',
        JSON.stringify(slash),
    );

    console.log('\n[overlays across tabs and resizes]');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await goto(page, '/discover');
    await page.locator('[data-testid="discover-search"]').fill('dune');
    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(600);
    check('sheet is open before the switch', await visible(page, '[data-testid="filter-sheet"]'));

    await page.locator('[data-testid="tab-settings"]').first().click({ force: true });
    await page.waitForTimeout(1000);
    const afterSwitch = await page.evaluate(() => ({
        path: location.pathname,
        sheet: !!document.querySelector('[data-testid="filter-sheet"]'),
    }));
    check(
        'switching tabs closes the sheet instead of leaving a hidden overlay',
        afterSwitch.path === '/settings' && afterSwitch.sheet === false,
        JSON.stringify(afterSwitch),
    );

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('Escape on Settings has nothing left to close', new URL(page.url()).pathname === '/settings');

    await page.locator('[data-testid="tab-discover"]').first().click();
    await page.waitForTimeout(400);
    check(
        'the query survives the tab switch',
        (await page.locator('[data-testid="discover-search"]').inputValue()) === 'dune',
    );

    // 390 → 1024 swaps the sheet for a popover; the open sheet must not linger.
    await page.locator('[data-testid="discover-filter"]').click();
    await page.waitForTimeout(600);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.waitForTimeout(900);
    const afterResize = await page.evaluate(() => ({
        sheet: !!document.querySelector('[data-testid="filter-sheet"]'),
        popover: !!document.querySelector('[data-testid="filter-popover"]'),
        query: document.querySelector('[data-testid="discover-search"]')?.value ?? null,
    }));
    check(
        'resizing into popover territory closes the sheet and keeps the query',
        afterResize.sheet === false && afterResize.popover === false && afterResize.query === 'dune',
        JSON.stringify(afterResize),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    check(
        'the overlay does not come back when the window returns',
        !(await visible(page, '[data-testid="filter-sheet"]')),
    );

    console.log('\n[touch vs mouse]');
    const touchContext = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: false,
    });
    const touchPage = await touchContext.newPage();
    await touchPage.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded' });
    await waitForShell(touchPage);
    await touchPage.locator('[data-testid="discover-filter"]').click();
    await touchPage.waitForTimeout(700);
    const touch = await touchPage.evaluate(() => ({
        sheet: !!document.querySelector('[data-testid="filter-sheet"]'),
        popover: !!document.querySelector('[data-testid="filter-popover"]'),
    }));
    check(
        'a fine-pointer-less window gets the sheet, not the popover (25.3)',
        touch.sheet && !touch.popover,
        JSON.stringify(touch),
    );
    const stickyHover = await touchPage.evaluate(() => {
        const el = document.querySelector('[data-testid="tab-home"]');
        el?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        return getComputedStyle(el).backgroundColor;
    });
    check('no sticky hover on a touch window (25.5)', stickyHover === 'rgba(0, 0, 0, 0)', stickyHover);
    await touchContext.close();

    console.log('\n[console]');
    check('no console errors or page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

    await browser.close();

    const failed = results.filter((result) => !result.pass);
    console.log(`\n[phase1-web] ${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length > 0) process.exit(1);
}

main().catch((error) => {
    console.error('[phase1-web] fatal', error);
    process.exit(1);
});
