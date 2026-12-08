/**
 * Regression run for the UI contracts around Detail, the Save glyph, the
 * filter footer and the Home banner:
 *
 *  1. Detail and the Player cover the whole window, navigation included, and
 *     the layout never changes for Detail: the content area keeps its normal
 *     box underneath and the navigation is simply not mounted over the page.
 *     Leaving Detail plays the page's closing fade and mounts the navigation
 *     at its final place in the frame the fade ends, so nothing appears late
 *     and nothing re-adjusts afterwards.
 *  2. The Save button's bookmark glyph used to paint *underneath* its absolutely
 *     positioned background (React Native Web paints positioned siblings above
 *     in-flow content): it was faint when translucent and invisible once saved.
 *     Now the glyph sits in its own positioned layer above it.
 *  3. On touch, expanding the filter groups used to push Show results and Reset
 *     out of the sheet and under the floating tab bar. Now the group list is
 *     the only flexible child and the footer stays inside the sheet.
 *  4. The Home banner is centred in the content area and its chevrons sit 12 px
 *     inside the banner's own edges, at every window width.
 *  5. The desktop window centres the page titles and Discover's filter and
 *     field; its sidebar reads the artwork through it; a hovered poster is not
 *     clipped by its strip and eases back on the way out; the mobile layout
 *     has no page buttons and scrolls by swiping.
 *
 *   node scripts/regression-ui.mjs
 *   SWIFT_BASE=http://127.0.0.1:8099 node scripts/regression-ui.mjs
 *
 * Screenshots land in docs/audit/. A failure exits 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'audit');
const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const results = [];
const consoleErrors = [];

function check(name, pass, detail = '') {
    results.push({ name, pass, detail });
    console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function loadPlaywright() {
    const entry = path.join(PLAYWRIGHT_DIR, 'node_modules', 'playwright', 'index.mjs');
    if (!fs.existsSync(entry)) throw new Error(`Playwright is not installed at ${PLAYWRIGHT_DIR}`);
    return import(`file://${entry.replace(/\\/g, '/')}`);
}

function watch(target) {
    target.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // TMDb is rate-limited from a CI host and the IMDb lookup is
        // CORS-closed in a browser; 12 says the app degrades on both.
        if (/api\.graphql\.imdb\.com|api\.themoviedb\.org|ERR_FAILED|429/.test(text)) return;
        // The streaming providers (vixsrc, 4khdhub) send no CORS header: a
        // browser cannot read them, which is exactly how 12 degrades.
        if (/blocked by CORS policy/.test(text) && /vixsrc|4khdhub|vidsrc|embed/.test(text)) return;
        consoleErrors.push(text);
    });
    target.on('pageerror', (error) => consoleErrors.push(String(error)));
}

/** A minimal PNG reader: Chromium writes 8-bit RGB or RGBA, unfiltered here. */
function readPng(buffer) {
    if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
    let offset = 8;
    let width = 0;
    let height = 0;
    let depth = 0;
    let colorType = 0;
    const chunks = [];
    while (offset < buffer.length) {
        const length = buffer.readUInt32BE(offset);
        const type = buffer.toString('ascii', offset + 4, offset + 8);
        const body = buffer.subarray(offset + 8, offset + 8 + length);
        if (type === 'IHDR') {
            width = body.readUInt32BE(0);
            height = body.readUInt32BE(4);
            depth = body[8];
            colorType = body[9];
            if (body[12] !== 0) throw new Error('interlaced PNG');
        } else if (type === 'IDAT') {
            chunks.push(body);
        } else if (type === 'IEND') {
            break;
        }
        offset += 12 + length;
    }
    if (depth !== 8) throw new Error(`unsupported bit depth ${depth}`);
    const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
    if (channels === 0) throw new Error(`unsupported colour type ${colorType}`);
    const raw = zlib.inflateSync(Buffer.concat(chunks));
    const stride = width * channels;
    const pixels = Buffer.alloc(height * stride);
    let cursor = 0;
    for (let y = 0; y < height; y += 1) {
        const filter = raw[cursor];
        cursor += 1;
        const line = raw.subarray(cursor, cursor + stride);
        cursor += stride;
        const row = pixels.subarray(y * stride, (y + 1) * stride);
        const previous = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null;
        for (let x = 0; x < stride; x += 1) {
            const left = x >= channels ? row[x - channels] : 0;
            const up = previous ? previous[x] : 0;
            const corner = previous && x >= channels ? previous[x - channels] : 0;
            let value = line[x];
            if (filter === 1) value += left;
            else if (filter === 2) value += up;
            else if (filter === 3) value += (left + up) >> 1;
            else if (filter === 4) {
                const total = left + up - corner;
                const a = Math.abs(total - left);
                const b = Math.abs(total - up);
                const c = Math.abs(total - corner);
                value += a <= b && a <= c ? left : b <= c ? up : corner;
            }
            row[x] = value & 0xff;
        }
    }
    return {
        width,
        height,
        at(x, y) {
            const index = y * stride + x * channels;
            return {
                r: pixels[index],
                g: pixels[index + 1],
                b: pixels[index + 2],
                a: channels === 4 ? pixels[index + 3] : 255,
            };
        },
    };
}

/** Counts the pixels a bookmark glyph paints: bright on dark, dark on white. */
function glyphPixels(image, mode) {
    const inset = Math.round(image.width * 0.3);
    let count = 0;
    for (let y = inset; y < image.height - inset; y += 1) {
        for (let x = inset; x < image.width - inset; x += 1) {
            const { r, g, b } = image.at(x, y);
            const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            if (mode === 'dark' ? luma < 96 : luma > 200) count += 1;
        }
    }
    return count;
}

async function openDetail(page, id = 550) {
    await page.goto(`${BASE}/movie/${id}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="detail-layer"]', { timeout: 120_000 });
    await page.waitForSelector('[data-testid="detail-save"]', { timeout: 120_000 });
    await page.waitForTimeout(1200);
}

function readDetailGeometry(page) {
    return page.evaluate(() => {
        const box = (testID) => {
            const node = document.querySelector(`[data-testid="${testID}"]`);
            return node ? node.getBoundingClientRect().toJSON() : null;
        };
        return {
            width: window.innerWidth,
            content: box('content'),
            detail: box('detail-layer'),
            sideNav: box('side-nav'),
            tabBar: box('tab-bar'),
            save: box('detail-save'),
            // Is the page what a click in the sidebar's column would hit?
            covered:
                document.elementFromPoint(45, window.innerHeight / 2)?.closest('[data-testid="detail-layer"]') !== null,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
    });
}

async function saveGlyph(page, file) {
    const box = await page.locator('[data-testid="detail-save"]').boundingBox();
    if (!box) throw new Error('the Save button has no box');
    const png = await page.screenshot({
        clip: { x: box.x, y: box.y, width: box.width, height: box.height },
        type: 'png',
    });
    fs.writeFileSync(path.join(OUT_DIR, file), png);
    return readPng(png);
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch({ channel: process.env.SWIFT_CHROME_CHANNEL ?? 'chrome' });

    // ------------------------- 1. no bars beside Detail on desktop ----\n
    for (const size of [
        { name: '1280x800', width: 1280, height: 800 },
        { name: '1920x1080', width: 1920, height: 1080 },
    ]) {
        const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
        const page = await context.newPage();
        watch(page);
        await openDetail(page);
        console.log(`[detail] ${size.name}`);
        const geometry = await readDetailGeometry(page);

        check(
            `${size.name}: Detail starts at the window's left edge`,
            geometry.detail !== null && Math.abs(geometry.detail.left) < 1.5,
            `${Math.round(geometry.detail?.left ?? -1)}`,
        );
        check(
            `${size.name}: Detail reaches the window's right edge`,
            geometry.detail !== null && Math.abs(geometry.detail.right - size.width) < 1.5,
            `${Math.round(geometry.detail?.right ?? -1)} vs ${size.width}`,
        );
        check(
            `${size.name}: Detail covers the navigation, so none of it shows`,
            geometry.covered,
            geometry.covered ? 'covered' : 'the sidebar paints above the page',
        );
        // No navigation is mounted over Detail, but the shell must not be
        // re-laid out for it either: the page underneath keeps its own content
        // area, so closing Detail cannot make anything resize or re-adjust.
        check(
            `${size.name}: no navigation is mounted over Detail`,
            geometry.sideNav === null,
            geometry.sideNav ? `a ${Math.round(geometry.sideNav.width)} px sidebar is showing` : 'hidden',
        );
        check(
            `${size.name}: the content area keeps its normal box underneath`,
            geometry.content !== null &&
                Math.abs(geometry.content.left - 90) < 1.5 &&
                Math.abs(geometry.content.right - size.width) < 1.5,
            `content ${Math.round(geometry.content?.left ?? -1)}→${Math.round(geometry.content?.right ?? -1)}`,
        );
        check(`${size.name}: no horizontal overflow`, geometry.overflow <= 0, `${geometry.overflow}px`);

        await page.screenshot({ path: path.join(OUT_DIR, `detail-${size.name}-regression.png`) });
        await context.close();
    }

    // --------- 1b. leaving Detail never reflows the shell ----
    {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        watch(page);
        await openDetail(page);
        console.log('[leave] 1280x800');

        const read = () =>
            page.evaluate(() => {
                const box = (testID) => {
                    const node = document.querySelector(`[data-testid="${testID}"]`);
                    return node ? node.getBoundingClientRect().toJSON() : null;
                };
                const layer = document.querySelector('[data-testid="page-detail"]');
                return {
                    content: box('content'),
                    sideNav: box('side-nav'),
                    pageOpacity: layer ? Number(getComputedStyle(layer).opacity) : null,
                };
            });
        const same = (a, b) =>
            a !== null &&
            b !== null &&
            Math.abs(a.left - b.left) < 1.5 &&
            Math.abs(a.top - b.top) < 1.5 &&
            Math.abs(a.width - b.width) < 1.5 &&
            Math.abs(a.height - b.height) < 1.5;

        const before = await read();
        await page.click('[data-testid="detail-back"]');
        // Back plays the page's closing fade (motion.slow = 260 ms): the page
        // is still mounted, fading, one frame later, and the navigation mounts
        // in the frame the fade ends, at its final width.
        await page.waitForTimeout(110);
        const during = await read();
        check(
            'Back fades the page out instead of cutting it out',
            during.pageOpacity !== null && during.pageOpacity < 1,
            during.pageOpacity === null ? 'gone already' : `opacity ${during.pageOpacity.toFixed(2)}`,
        );
        await page.waitForTimeout(400);
        await page.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        const after = await read();
        check(
            'the page is gone once its closing fade ends',
            after.pageOpacity === null,
            after.pageOpacity === null ? 'gone' : `still mounted at opacity ${after.pageOpacity}`,
        );
        check(
            'the navigation is already there in that frame',
            after.sideNav !== null && Math.abs(after.sideNav.width - 75) < 1.5,
            `sidebar ${Math.round(after.sideNav?.width ?? -1)} px`,
        );
        check(
            'the content area keeps exactly its box',
            same(before.content, after.content),
            `content ${Math.round(after.content?.left ?? -1)}→${Math.round(after.content?.right ?? -1)}`,
        );
        check(
            'the shell is exactly the shell before it opened',
            same(before.content, after.content) && after.sideNav !== null,
            `sidebar ${Math.round(after.sideNav?.width ?? -1)} px`,
        );

        await page.screenshot({ path: path.join(OUT_DIR, 'detail-left-1280-regression.png') });
        await context.close();
    }

    // ------------------- 2. the Save glyph paints above its background ----
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await openDetail(page);
        console.log('[save] 390x844');
        const geometry = await readDetailGeometry(page);
        check(
            '390x844: Detail fills the phone window and covers the tab bar',
            geometry.detail !== null &&
                Math.abs(geometry.detail.left) < 1.5 &&
                Math.abs(geometry.detail.right - 390) < 1.5 &&
                geometry.covered,
            `left ${Math.round(geometry.detail?.left ?? -1)}, ${geometry.covered ? 'covered' : 'tab bar showing over it'}`,
        );

        const unsaved = await saveGlyph(page, 'save-glyph-unsaved-390x844.png');
        const bright = glyphPixels(unsaved, 'light');
        check(
            'the unsaved bookmark is drawn in white over the translucent button',
            bright > 12,
            `${bright} bright pixels`,
        );

        await page.click('[data-testid="detail-save"]');
        await page.waitForTimeout(900);
        const saved = await saveGlyph(page, 'save-glyph-saved-390x844.png');
        const dark = glyphPixels(saved, 'dark');
        check('the saved bookmark is drawn in black over the solid white button', dark > 12, `${dark} dark pixels`);
        await page.screenshot({ path: path.join(OUT_DIR, 'detail-390x844-regression.png') });
        await context.close();
    }

    // ------------- 3. the filter footer stays above the tab bar ----
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await page.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await page.waitForSelector('[data-testid="discover-filter"]', { timeout: 120_000 });
        console.log('[filters] 390x844, every group expanded');

        await page.click('[data-testid="discover-filter"]');
        await page.waitForSelector('[data-testid="filter-panel"]', { timeout: 10_000 });
        await page.waitForTimeout(500);

        const more = await page.evaluate(() =>
            [...document.querySelectorAll('[data-testid^="filter-more-"]')].map((node) =>
                node.getAttribute('data-testid'),
            ),
        );
        check(
            'Genre and Year are the two groups longer than six, so only they offer “See more..”',
            more.join(',') === 'filter-more-genre,filter-more-year',
            more.join(','),
        );
        for (const testID of more) {
            await page.click(`[data-testid="${testID}"]`);
            await page.waitForTimeout(150);
        }
        await page.waitForTimeout(400);

        const layout = await page.evaluate(() => {
            const box = (testID) => {
                const node = document.querySelector(`[data-testid="${testID}"]`);
                return node ? node.getBoundingClientRect().toJSON() : null;
            };
            const sheet = box('filter-sheet');
            const apply = box('filter-apply');
            const reset = box('filter-reset');
            const tabBar = box('tab-bar');
            const panel = box('filter-panel');
            const scroller = [...document.querySelectorAll('[data-testid="filter-panel"] *')].find(
                (node) => getComputedStyle(node).overflowY === 'auto',
            );
            return {
                windowHeight: window.innerHeight,
                sheet,
                panel,
                apply,
                reset,
                tabBar,
                scroll: scroller
                    ? {
                          clientHeight: scroller.clientHeight,
                          scrollHeight: scroller.scrollHeight,
                          top: scroller.getBoundingClientRect().top,
                          bottom: scroller.getBoundingClientRect().bottom,
                      }
                    : null,
            };
        });

        check(
            'the footer stays inside the sheet',
            layout.sheet !== null &&
                layout.apply !== null &&
                layout.apply.bottom <= layout.sheet.bottom + 1 &&
                layout.apply.top >= layout.sheet.top,
            layout.sheet
                ? `${Math.round(layout.apply?.bottom ?? -1)} vs sheet ${Math.round(layout.sheet.bottom)}`
                : 'no sheet',
        );
        check(
            'Show results and Reset stay above the floating tab bar',
            layout.tabBar !== null &&
                layout.apply !== null &&
                layout.apply.bottom <= layout.tabBar.top + 1 &&
                layout.reset !== null &&
                layout.reset.bottom <= layout.tabBar.top + 1,
            layout.tabBar
                ? `footer bottom ${Math.round(layout.apply?.bottom ?? -1)} vs tab bar top ${Math.round(layout.tabBar.top)}`
                : 'no tab bar',
        );
        check(
            'the footer is on screen, not below the window',
            layout.apply !== null && layout.apply.bottom <= layout.windowHeight,
            `${Math.round(layout.apply?.bottom ?? -1)} of ${layout.windowHeight}`,
        );
        check(
            'every expanded group scrolls inside the space left, not over the footer',
            layout.scroll === null ||
                (layout.scroll.bottom <= (layout.apply?.top ?? 0) + 1 &&
                    layout.scroll.scrollHeight > layout.scroll.clientHeight),
            layout.scroll
                ? `list ${Math.round(layout.scroll.top)}→${Math.round(layout.scroll.bottom)}, footer at ${Math.round(layout.apply?.top ?? -1)}`
                : 'no scroller',
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'filter-expanded-390x844-regression.png') });

        await page.click('[data-testid="filter-apply"]');
        await page.waitForTimeout(800);
        check(
            'Show results still applies and closes the sheet',
            (await page.locator('[data-testid="filter-sheet"]').count()) === 0,
            `${await page.locator('[data-testid="filter-sheet"]').count()} sheets left`,
        );
        await context.close();
    }

    // ------------------- 5. Discover loads a page of 50 at once ----
    {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        watch(page);
        await page.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await page.waitForSelector('[data-testid="discover-grid"] [data-testid^="grid-card-"]', {
            timeout: 120_000,
        });
        await page.waitForTimeout(1500);
        console.log('[discover] 1280x800 page size');
        const cards = await page.evaluate(
            () =>
                new Set(
                    [...document.querySelectorAll('[data-testid="discover-grid"] [data-testid^="grid-card-"]')]
                        .filter((node) => !(node.getAttribute('data-testid') ?? '').endsWith('-title'))
                        .map((node) => node.getAttribute('data-testid')),
                ).size,
        );
        check(
            "the first Discover page paints 50 cards, 2.5x TMDb's 20",
            cards >= 50,
            `${cards} cards before scrolling`,
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-1280-regression.png') });
        await context.close();
    }

    // ------------- 4. the banner is centred and its chevrons follow it ----
    for (const size of [
        { name: '1280x800', width: 1280, height: 800 },
        { name: '1440x900', width: 1440, height: 900 },
        { name: '1920x1080', width: 1920, height: 1080 },
    ]) {
        const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
        const page = await context.newPage();
        watch(page);
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await page.waitForSelector('[data-testid="hero-pager"]', { timeout: 120_000 });
        await page.waitForTimeout(600);
        console.log(`[hero] ${size.name}`);

        const hero = await page.evaluate(() => {
            const box = (selector) => {
                const node = document.querySelector(selector);
                return node ? node.getBoundingClientRect().toJSON() : null;
            };
            return {
                pager: box('[data-testid="hero-pager"]'),
                slide: box('[data-testid="hero-slide-0"], [data-testid^="hero-slide-"]'),
                prev: box('[data-testid="hero-prev"]'),
                next: box('[data-testid="hero-next"]'),
            };
        });

        const leftGap = hero.slide !== null && hero.pager !== null ? hero.slide.left - hero.pager.left : -1;
        const rightGap = hero.slide !== null && hero.pager !== null ? hero.pager.right - hero.slide.right : -1;
        check(
            `${size.name}: the banner is centred in the content area`,
            hero.slide !== null && leftGap >= 0 && Math.abs(leftGap - rightGap) < 1.5,
            `gaps ${Math.round(leftGap)} / ${Math.round(rightGap)}`,
        );
        check(
            `${size.name}: the back chevron sits 12 px inside the banner's left edge`,
            hero.prev !== null && hero.slide !== null && Math.abs(hero.prev.left - (hero.slide.left + 12)) < 1.5,
            `${Math.round(hero.prev?.left ?? -1)} vs ${Math.round((hero.slide?.left ?? 0) + 12)}`,
        );
        check(
            `${size.name}: the forward chevron sits 12 px inside the banner's right edge`,
            hero.next !== null && hero.slide !== null && Math.abs(hero.next.right - (hero.slide.right - 12)) < 1.5,
            `${Math.round(hero.next?.right ?? -1)} vs ${Math.round((hero.slide?.right ?? 0) - 12)}`,
        );

        await page.screenshot({ path: path.join(OUT_DIR, `hero-${size.name}-regression.png`) });
        await context.close();
    }

    // --------- 6. the desktop window and the touch layout ----
    {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        watch(page);
        const center = (box) => (box === null ? -1 : (box.left + box.right) / 2);
        const titleIn = (text) =>
            page.evaluate((label) => {
                const rect = (node) => (node ? node.getBoundingClientRect().toJSON() : null);
                const content = document.querySelector('[data-testid="content"]');
                const title = [...content.querySelectorAll('div')].find(
                    (node) => node.textContent === label && node.children.length === 0,
                );
                return { content: rect(content), title: rect(title) };
            }, text);

        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await page.waitForSelector('[data-testid="hero-pager"]', { timeout: 120_000 });
        await page.waitForTimeout(1200);
        console.log('[window] 1440x900');

        const home = await titleIn('Swift');
        check(
            '1440x900: the Home title is centred in the content area',
            Math.abs(center(home.title) - center(home.content)) < 2,
            `title ${Math.round(center(home.title))}, content ${Math.round(center(home.content))}`,
        );
        const navAlpha = await page.evaluate(() => {
            const color = getComputedStyle(document.querySelector('[data-testid="side-nav"]')).backgroundColor;
            const parts = (color.match(/[\d.]+/g) ?? []).map(Number);
            return parts.length === 4 ? parts[3] : 1;
        });
        check('the desktop sidebar reads the artwork through it', navAlpha < 0.9, `alpha ${navAlpha}`);

        // Hovering the first shelf's first poster must not clip its artwork,
        // and leaving it must ease back instead of snapping to 1.
        await page.locator('[data-testid$="-card-0"]').first().hover();
        await page.waitForTimeout(320);
        const lifted = await page.evaluate(() => {
            const card = document.querySelector('[data-testid$="-card-0"]');
            const strip = card.closest('[data-testid$="-strip"]');
            return {
                card: card.getBoundingClientRect().toJSON(),
                strip: strip.getBoundingClientRect().toJSON(),
                scale: card.getBoundingClientRect().width / card.offsetWidth,
            };
        });
        check(
            'a hovered poster is not clipped at the top by its strip',
            lifted.card.top >= lifted.strip.top - 0.5,
            `card ${Math.round(lifted.card.top)} vs strip ${Math.round(lifted.strip.top)}`,
        );
        check('the hovered poster scales to 1.03', Math.abs(lifted.scale - 1.03) < 0.002, lifted.scale.toFixed(3));
        await page.evaluate(() => {
            const card = document.querySelector('[data-testid$="-card-0"]');
            window.__samples = [];
            const start = performance.now();
            const tick = () => {
                window.__samples.push(card.getBoundingClientRect().width / card.offsetWidth);
                if (performance.now() - start < 420) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
        await page.mouse.move(20, 20);
        await page.waitForTimeout(520);
        const samples = await page.evaluate(() => window.__samples);
        const between = samples.filter((value) => value > 1.0005 && value < 1.0295).length;
        check(
            'leaving a poster eases it back instead of snapping',
            between > 0 && Math.abs(samples[samples.length - 1] - 1) < 0.001,
            `${between} in-between frames, last ${(samples[samples.length - 1] ?? -1).toFixed(3)}`,
        );

        await page.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await page.waitForSelector('[data-testid="discover-grid"] [data-testid^="grid-card-"]', { timeout: 120_000 });
        await page.waitForTimeout(1500);
        const discover = await titleIn('Discover');
        const controls = await page.evaluate(() => {
            const box = (testID) => {
                const node = document.querySelector(`[data-testid="${testID}"]`);
                return node ? node.getBoundingClientRect().toJSON() : null;
            };
            return { filter: box('discover-filter'), field: box('discover-field') };
        });
        check(
            '1440x900: the Discover title is centred',
            Math.abs(center(discover.title) - center(discover.content)) < 2,
            `title ${Math.round(center(discover.title))}, content ${Math.round(center(discover.content))}`,
        );
        check(
            '1440x900: the filter and the field are centred under the title',
            Math.abs((controls.filter.left + controls.field.right) / 2 - center(discover.content)) < 2,
            `cluster ${Math.round((controls.filter.left + controls.field.right) / 2)}`,
        );

        await page.goto(`${BASE}/settings`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await page.waitForSelector('[data-testid="page-settings"]', { timeout: 120_000 });
        await page.waitForTimeout(700);
        const settings = await titleIn('Settings');
        check(
            '1440x900: the Settings title is centred',
            Math.abs(center(settings.title) - center(settings.content)) < 2,
            `title ${Math.round(center(settings.title))}, content ${Math.round(center(settings.content))}`,
        );
        await context.close();

        const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const mobile = await phone.newPage();
        watch(mobile);
        await mobile.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await mobile.waitForSelector('[data-testid="page-home"]', { timeout: 120_000 });
        await mobile.waitForTimeout(1200);
        console.log('[window] 390x844 touch');
        const touch = await mobile.evaluate(() => {
            const rect = (node) => (node ? node.getBoundingClientRect().toJSON() : null);
            const content = document.querySelector('[data-testid="content"]');
            const title = [...content.querySelectorAll('div')].find(
                (node) => node.textContent === 'Swift' && node.children.length === 0,
            );
            const strips = [...document.querySelectorAll('[data-testid$="-strip"]')];
            return {
                content: rect(content),
                title: rect(title),
                align: title ? getComputedStyle(title).textAlign : null,
                buttons: document.querySelectorAll('[data-testid$="-prev"], [data-testid$="-next"]').length,
                swipe: strips.length > 0 && strips.every((strip) => getComputedStyle(strip).overflowX !== 'visible'),
            };
        });
        check(
            '390x844: shelves scroll by swiping, with no page buttons',
            touch.buttons === 0 && touch.swipe,
            `${touch.buttons} buttons, ${touch.swipe ? 'swipeable' : 'not swipeable'}`,
        );
        check(
            '390x844: the compact title stays left-aligned',
            touch.title.left - touch.content.left <= 40 && (touch.align === 'start' || touch.align === 'left'),
            `${touch.align} at ${Math.round(touch.title.left)} (content ${Math.round(touch.content.left)})`,
        );
        await phone.close();
    }

    check(
        'no console errors or page errors outside the expected network noise',
        consoleErrors.length === 0,
        consoleErrors.slice(0, 3).join(' | '),
    );

    await browser.close();

    const passed = results.filter((result) => result.pass).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    fs.writeFileSync(
        path.join(OUT_DIR, 'regression-results.json'),
        JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results }, null, 2),
    );
    if (passed !== results.length) process.exitCode = 1;
}

await main();
