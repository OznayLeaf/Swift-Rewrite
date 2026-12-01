/**
 * Phase 3 acceptance run (architecture.md 24, 13, 25.3): Home on four window
 * sizes, the hero pager's gestures and auto-advance, the shelves' mouse
 * chevrons, keyboard operation, Continue Watching / Your Saved from seeded
 * stores, and an offline reload from cache.
 *
 *   node scripts/phase3-web.mjs
 *   SWIFT_BASE=http://localhost:8082 node scripts/phase3-web.mjs
 *
 * Screenshots land in docs/phase3/. A failure exits 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'phase3');
const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const SIZES = [
    { name: '390x844', width: 390, height: 844, gutter: 16, cardW: 132, cardH: 246, heroH: 384, nav: 0 },
    { name: '820x1180', width: 820, height: 1180, gutter: 24, cardW: 148, cardH: 270, heroH: 440, nav: 80 },
    { name: '1280x800', width: 1280, height: 800, gutter: 32, cardW: 168, cardH: 304, heroH: 520, nav: 232 },
    { name: '1920x1080', width: 1920, height: 1080, gutter: 40, cardW: 184, cardH: 328, heroH: 560, nav: 232 },
];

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

const SHELVES = ['shelf-suggested-movies', 'shelf-suggested-tv-shows'];

async function waitForHome(page) {
    await page.waitForSelector('[data-testid="page-home"]', { timeout: 120_000 });
}

async function waitForShelves(page) {
    await page.waitForFunction((ids) => ids.every((id) => document.querySelector(`[data-testid="${id}"]`)), SHELVES, {
        timeout: 120_000,
    });
}

async function metrics(page) {
    return page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
        const shelf = document.querySelector('[data-testid="shelf-suggested-movies"]');
        const card = document.querySelector('[data-testid="shelf-suggested-movies-card-0"]');
        const heading = shelf?.querySelector('div[dir="auto"]');
        const style = heading ? getComputedStyle(heading) : null;
        return {
            hero: rect('[data-testid="hero-pager"]'),
            slide: rect('[data-testid="hero-slide-0"]'),
            shelf: rect('[data-testid="shelf-suggested-movies"]'),
            card: card?.getBoundingClientRect().toJSON() ?? null,
            cards: shelf?.querySelectorAll('[data-testid*="-card-"]').length ?? 0,
            headingSize: style?.fontSize ?? null,
            headingWeight: style?.fontWeight ?? null,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            title: document.title,
        };
    });
}

/** Reads the visible slide's index from the pager's transform / rendered card. */
async function heroIndex(page, compact) {
    return page.evaluate((isCompact) => {
        if (!isCompact) {
            const cards = [...document.querySelectorAll('[data-testid^="hero-slide-"]')];
            return cards.length === 1 ? Number(cards[0]?.getAttribute('data-testid')?.replace('hero-slide-', '')) : -1;
        }
        const pager = document.querySelector('[data-testid="hero-pager"]');
        const strip = pager?.firstElementChild?.firstElementChild;
        const transform = strip ? getComputedStyle(strip).transform : '';
        const match = /matrix\(1, 0, 0, 1, (-?[\d.]+),/.exec(transform);
        const first = pager?.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect().x ?? 0;
        const pagerX = pager?.getBoundingClientRect().x ?? 0;
        const slideWidth = pager?.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect().width ?? 1;
        const shift = first - pagerX;
        const step = slideWidth + 12;
        return Math.round(Math.abs(shift) / step) * (shift <= 0 ? 1 : 0) || 0;
    }, compact);
}

async function seedLibrary(page) {
    await page.evaluate(async () => {
        const rows = {
            watch_later: {
                version: 1,
                items: [
                    {
                        id: 550,
                        kind: 'movie',
                        name: 'Fight Club',
                        year: 1999,
                        posterPath: '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg',
                        rating: 8.4,
                        addedAt: 2,
                    },
                    {
                        id: 27205,
                        kind: 'movie',
                        name: 'Inception',
                        year: 2010,
                        posterPath: '/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg',
                        rating: 8.4,
                        addedAt: 1,
                    },
                ],
            },
            progress: {
                version: 1,
                items: [
                    {
                        id: 1399,
                        kind: 'tv',
                        name: 'Game of Thrones',
                        posterPath: '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg',
                        season: 1,
                        episode: 2,
                        positionMs: 1_740_000,
                        durationMs: 2_460_000,
                        updatedAt: 3,
                    },
                    {
                        id: 27205,
                        kind: 'movie',
                        name: 'Inception',
                        posterPath: '/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg',
                        positionMs: 4_000,
                        durationMs: 8_880_000,
                        updatedAt: 2,
                    },
                ],
            },
            watched: {
                version: 1,
                items: [{ id: 550, kind: 'movie', name: 'Fight Club', posterPath: null, watchedAt: 1 }],
            },
        };
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('swift', 1);
            request.onupgradeneeded = () => {
                if (!request.result.objectStoreNames.contains('kv')) request.result.createObjectStore('kv');
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        await new Promise((resolve, reject) => {
            const tx = db.transaction('kv', 'readwrite');
            const store = tx.objectStore('kv');
            for (const [key, value] of Object.entries(rows))
                store.put({ value: JSON.stringify(value), at: Date.now() }, key);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        db.close();
    });
}

/** 25.1: the content is capped and centred, so the gutter is measured from the centred edge. */
function contentWidthFor(size) {
    const available = size.width - size.nav;
    const cap = size.width >= 1440 ? 1600 : size.width >= 1024 ? 1280 : 0;
    return cap > 0 ? Math.min(available, cap) : available;
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch({ channel: process.env.SWIFT_CHROME_CHANNEL ?? 'chrome' });
    const consoleErrors = [];

    function watch(target) {
        target.on('console', (message) => {
            if (message.type() === 'error') consoleErrors.push(message.text());
        });
        target.on('pageerror', (error) => consoleErrors.push(String(error)));
    }

    const touchContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        hasTouch: true,
    });
    let page = await touchContext.newPage();
    watch(page);
    const cdp = await touchContext.newCDPSession(page);

    console.log(`\n[layout] ${BASE}`);
    for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await waitForHome(page);
        await waitForShelves(page);
        await page.waitForTimeout(600);

        const m = await metrics(page);
        const contentWidth = contentWidthFor(size);
        const inner = contentWidth - size.gutter * 2;
        const heroWidth = size.width >= 1024 ? Math.min(inner, 1280) : inner;
        const centredGutter = size.gutter + (size.width - size.nav - contentWidth) / 2;

        check(
            `${size.name}: hero ${Math.round(heroWidth)}x${size.heroH}`,
            Boolean(m.slide) &&
                Math.round(m.slide.width) === Math.round(heroWidth) &&
                Math.round(m.slide.height) === size.heroH,
            m.slide ? `${Math.round(m.slide.width)}x${Math.round(m.slide.height)}` : 'missing',
        );
        check(
            `${size.name}: shelf card ${size.cardW}x${size.cardH}`,
            Boolean(m.card) && Math.round(m.card.width) === size.cardW && Math.round(m.card.height) === size.cardH,
            m.card ? `${Math.round(m.card.width)}x${Math.round(m.card.height)}` : 'missing',
        );
        check(`${size.name}: 14 cards per suggestion shelf`, m.cards === 14, `${m.cards}`);
        check(
            `${size.name}: heading ${size.width >= 1024 ? 22 : 20}/700`,
            m.headingSize === `${size.width >= 1024 ? 22 : 20}px` && m.headingWeight === '700',
            `${m.headingSize} ${m.headingWeight}`,
        );
        check(`${size.name}: no horizontal overflow`, m.overflow <= 0, `${m.overflow}px`);
        check(
            `${size.name}: window gutter ${centredGutter}`,
            Boolean(m.shelf) && Math.round(m.shelf.x - size.nav) === Math.round(centredGutter),
            m.shelf ? `${Math.round(m.shelf.x - size.nav)}` : 'missing',
        );

        await page.screenshot({ path: path.join(OUT_DIR, `home-${size.name}.png`) });
    }

    // ---- compact hero: swipe, auto-advance, hover and visibility pause ----
    console.log('\n[hero] 390x844');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitForHome(page);
    await page.waitForTimeout(1200);

    const before = await page.evaluate(() => {
        const pager = document.querySelector('[data-testid="hero-pager"]');
        const slide = document.querySelector('[data-testid="hero-slide-0"]');
        const x = slide?.getBoundingClientRect().x ?? 0;
        return { pager: pager?.getBoundingClientRect().toJSON(), x };
    });
    const box = before.pager;
    const y = box.y + box.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width - 60, y }] });
    for (let step = 1; step <= 6; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: box.x + box.width - 60 - step * 20, y }],
        });
        await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    const afterSwipe = await page.evaluate(
        () => document.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect().x ?? 0,
    );
    const stepWidth = 358 + 12;
    check(
        'a left swipe advances exactly one slide',
        Math.abs(afterSwipe - (before.x - stepWidth)) < 2,
        `${Math.round(before.x)} → ${Math.round(afterSwipe)}`,
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'hero-swiped-390x844.png') });

    const swipeIndex = await page.evaluate(() => {
        const pager = document.querySelector('[data-testid="hero-pager"]');
        const slide = document.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect();
        const pagerBox = pager?.getBoundingClientRect();
        return slide && pagerBox ? Math.round(Math.abs(slide.x - pagerBox.x) / (slide.width + 12)) : -1;
    });
    await page.waitForTimeout(7600);
    const autoIndex = await page.evaluate(() => {
        const pager = document.querySelector('[data-testid="hero-pager"]');
        const slide = document.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect();
        const pagerBox = pager?.getBoundingClientRect();
        return slide && pagerBox ? Math.round(Math.abs(slide.x - pagerBox.x) / (slide.width + 12)) % 5 : -1;
    });
    check(
        'auto-advance moves one slide after seven quiet seconds',
        autoIndex === (swipeIndex + 1) % 5,
        `${swipeIndex} → ${autoIndex}`,
    );

    // A hidden document is the browser's background signal (13.2, 6.6).
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(500);
    const hiddenStart = await page.evaluate(() => {
        const pager = document.querySelector('[data-testid="hero-pager"]');
        const slide = document.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect();
        const pagerBox = pager?.getBoundingClientRect();
        return slide && pagerBox ? Math.round(Math.abs(slide.x - pagerBox.x) / (slide.width + 12)) % 5 : -1;
    });
    await page.waitForTimeout(7600);
    const hiddenEnd = await page.evaluate(() => {
        const pager = document.querySelector('[data-testid="hero-pager"]');
        const slide = document.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect();
        const pagerBox = pager?.getBoundingClientRect();
        return slide && pagerBox ? Math.round(Math.abs(slide.x - pagerBox.x) / (slide.width + 12)) % 5 : -1;
    });
    check('a hidden document pauses auto-advance', hiddenStart === hiddenEnd, `${hiddenStart} → ${hiddenEnd}`);
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
    });

    // ---- a pointer-fine window: hero chevrons, shelf paging, hover pause ----
    console.log('\n[mouse] 1280x800');
    const mouseContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const mouse = await mouseContext.newPage();
    watch(mouse);
    page = mouse;
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitForHome(page);
    await waitForShelves(page);
    await page.waitForTimeout(400);

    // 390x844 with a mouse: the same hero pauses while the pointer rests on it.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    const heroSmall = await page.locator('[data-testid="hero-pager"]').boundingBox();
    await page.mouse.move(heroSmall.x + 40, heroSmall.y + 40);
    await page.waitForTimeout(400);
    const hoverRead = () =>
        page.evaluate(() => {
            const pager = document.querySelector('[data-testid="hero-pager"]');
            const slide = document.querySelector('[data-testid="hero-slide-0"]')?.getBoundingClientRect();
            const pagerBox = pager?.getBoundingClientRect();
            return slide && pagerBox ? Math.round(Math.abs(slide.x - pagerBox.x) / (slide.width + 12)) % 5 : -1;
        });
    const hoverStart = await hoverRead();
    await page.waitForTimeout(7600);
    const hoverEnd = await hoverRead();
    check('hovering the banner pauses auto-advance', hoverStart === hoverEnd, `${hoverStart} → ${hoverEnd}`);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(500);
    const heroBox = await page.locator('[data-testid="hero-pager"]').boundingBox();
    await page.mouse.move(heroBox.x + heroBox.width / 2, heroBox.y + heroBox.height / 2);
    await page.waitForTimeout(400);
    const chevrons = await page.locator('[data-testid="hero-next"]').count();
    check('hero chevrons appear on hover', chevrons === 1, `${chevrons}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'hero-hover-1280x800.png') });
    const wideBefore = await page.evaluate(() =>
        document.querySelector('[data-testid^="hero-slide-"]')?.getAttribute('data-testid'),
    );
    await page.locator('[data-testid="hero-next"]').click();
    await page.waitForTimeout(600);
    const wideAfter = await page.evaluate(() =>
        document.querySelector('[data-testid^="hero-slide-"]')?.getAttribute('data-testid'),
    );
    check('the next chevron advances the wide hero', wideBefore !== wideAfter, `${wideBefore} → ${wideAfter}`);

    const strip = page.locator('[data-testid="shelf-suggested-movies-strip"]');
    await page.locator('[data-testid="shelf-suggested-movies"]').hover();
    await page.waitForTimeout(400);
    const shelfChevron = await page.locator('[data-testid="shelf-suggested-movies-next"]').count();
    check('shelf chevrons appear on hover', shelfChevron === 1, `${shelfChevron}`);
    const scrollBefore = await strip.evaluate((element) => element.scrollLeft);
    await page.locator('[data-testid="shelf-suggested-movies-next"]').click();
    await page.waitForTimeout(600);
    const scrollAfter = await strip.evaluate((element) => element.scrollLeft);
    const viewport = await strip.evaluate((element) => element.clientWidth);
    check(
        'a chevron pages by about 80% of the visible width',
        Math.abs(scrollAfter - (scrollBefore + viewport * 0.8)) < 12,
        `${Math.round(scrollBefore)} → ${Math.round(scrollAfter)} (page ${Math.round(viewport * 0.8)})`,
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'shelf-paged-1280x800.png') });

    // ---- keyboard ----
    // A fresh document: Chromium remembers the last focused element as the next
    // Tab start point even after a blur.
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitForHome(page);
    await waitForShelves(page);
    await page.waitForTimeout(300);
    await page.keyboard.press('Tab');
    const firstFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    check('the first Tab stop is the navigation', firstFocus === 'tab-home', String(firstFocus));
    await page.locator('[data-testid="shelf-suggested-movies-card-0"]').focus();
    const focusedCard = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const detailOpen = await page.locator('[data-testid="detail-stub"]').count();
    check(
        'Enter on a card opens its Detail',
        focusedCard === 'shelf-suggested-movies-card-0' && detailOpen === 1,
        `${focusedCard}, detail=${detailOpen}`,
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    check(
        'Escape returns to Home',
        (await page.locator('[data-testid="page-home"]').isVisible()) &&
            (await page.locator('[data-testid="detail-stub"]').count()) === 0,
    );

    // The hero's two taps: the artwork opens Detail, the pill opens the player.
    const activeSlide = await page.evaluate(() =>
        document.querySelector('[data-testid^="hero-slide-"]')?.getAttribute('data-testid'),
    );
    const slideIndex = Number(activeSlide?.replace('hero-slide-', '') ?? 0);
    await page.locator(`[data-testid="hero-artwork-${slideIndex}"]`).click();
    await page.waitForTimeout(300);
    check('tapping the hero artwork opens Detail', (await page.locator('[data-testid="detail-stub"]').count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="detail-stub"]', { state: 'detached', timeout: 5_000 });
    await page.waitForTimeout(200);
    await page.locator(`[data-testid="hero-watch-${slideIndex}"]`).click();
    await page.waitForTimeout(300);
    check('Watch Now opens the player for a film', (await page.locator('[data-testid="player-stub"]').count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // Wheel: vertical scroll belongs to the page, horizontal to the shelf (6.4).
    const pageScrollBefore = await page.evaluate(() => document.querySelector('[data-testid="page-home"]').scrollTop);
    const shelfBeforeVertical = await strip.evaluate((element) => element.scrollLeft);
    await page.locator('[data-testid="shelf-suggested-movies"]').hover();
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(400);
    const pageScrollAfter = await page.evaluate(() => document.querySelector('[data-testid="page-home"]').scrollTop);
    const shelfAfterWheel = await strip.evaluate((element) => element.scrollLeft);
    check(
        'a vertical wheel scrolls the page, not the shelf',
        pageScrollAfter > pageScrollBefore + 100 && Math.abs(shelfAfterWheel - shelfBeforeVertical) < 2,
        `${pageScrollBefore} → ${pageScrollAfter}, shelf ${shelfBeforeVertical} → ${shelfAfterWheel}`,
    );

    const horizontalBefore = await strip.evaluate((element) => element.scrollLeft);
    await page.locator('[data-testid="shelf-suggested-movies"]').hover();
    await page.mouse.wheel(240, 0);
    await page.waitForTimeout(400);
    const horizontalAfter = await strip.evaluate((element) => element.scrollLeft);
    check(
        'a horizontal wheel scrolls the shelf',
        horizontalAfter > horizontalBefore + 100,
        `${horizontalBefore} → ${horizontalAfter}`,
    );

    // ---- library shelves ----
    // The header's Install slot only exists when the browser can install (13.1).
    console.log('\n[install] header cluster');
    check(
        'no Install button before the browser offers one',
        (await page.locator('[data-testid="home-install"]').count()) === 0,
    );
    await page.evaluate(() => {
        const event = new Event('beforeinstallprompt');
        event.prompt = () => {
            window.__installAsked = true;
            return Promise.resolve();
        };
        window.dispatchEvent(event);
    });
    await page.waitForTimeout(200);
    await page.locator('[data-testid="home-install"]').click();
    check(
        'the Install button appears with the offer and asks the browser to install',
        await page.evaluate(
            () => window.__installAsked === true && document.querySelector('[data-testid="home-install"]') === null,
        ),
    );

    console.log('\n[library] seeded stores');
    await seedLibrary(page);
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitForHome(page);
    await waitForShelves(page);
    await page.waitForTimeout(800);

    const library = await page.evaluate(() => {
        const shelf = (id) => document.querySelector(`[data-testid="${id}"]`);
        const continueShelf = shelf('shelf-continue-watching');
        const savedShelf = shelf('shelf-your-saved');
        const cards = [...(continueShelf?.querySelectorAll('[data-testid*="-card-"]') ?? [])];
        return {
            continue: cards.length,
            continueLabels: cards.map((card) => card.textContent),
            saved: savedShelf?.querySelectorAll('[data-testid*="-card-"]').length ?? 0,
            savedFirst: savedShelf?.querySelector('[data-testid*="-card-0"]')?.textContent ?? null,
            watchedBadge: [...(savedShelf?.querySelectorAll('svg') ?? [])].length,
            order: [...document.querySelectorAll('[data-testid^="shelf-"]')]
                .map((element) => element.getAttribute('data-testid'))
                .filter(
                    (id) =>
                        id &&
                        !id.endsWith('-strip') &&
                        !id.endsWith('-prev') &&
                        !id.endsWith('-next') &&
                        !id.includes('-card-'),
                ),
        };
    });
    check('Continue Watching shows both resumable entries', library.continue === 2, `${library.continue}`);
    check(
        'Continue Watching labels the show with its episode and time left',
        library.continueLabels.some((label) => label?.includes('S1E2')) &&
            library.continueLabels.some((label) => label?.includes('min left')),
        JSON.stringify(library.continueLabels),
    );
    check(
        'Your Saved shows two saved titles, newest first',
        library.saved === 2 && Boolean(library.savedFirst?.includes('Fight Club')),
        `${library.saved} ${library.savedFirst}`,
    );
    check(
        'the shelves keep their fixed order',
        JSON.stringify(library.order) ===
            JSON.stringify([
                'shelf-continue-watching',
                'shelf-your-saved',
                'shelf-suggested-movies',
                'shelf-suggested-tv-shows',
            ]),
        JSON.stringify(library.order),
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'home-library-1280x800.png') });

    // A finished title grows its eye badge without a reload.
    await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('swift', 1);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        await new Promise((resolve) => {
            const tx = db.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(
                {
                    value: JSON.stringify({
                        version: 1,
                        items: [
                            { id: 550, kind: 'movie', name: 'Fight Club', posterPath: null, watchedAt: 1 },
                            { id: 27205, kind: 'movie', name: 'Inception', posterPath: null, watchedAt: 2 },
                        ],
                    }),
                    at: Date.now(),
                },
                'watched',
            );
            tx.oncomplete = () => resolve();
        });
        db.close();
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForHome(page);
    await waitForShelves(page);
    await page.waitForTimeout(600);
    const eyes = await page.evaluate(
        () => document.querySelector('[data-testid="shelf-your-saved"]')?.querySelectorAll('svg').length ?? 0,
    );
    check('a watched title carries its eye badge on Your Saved', eyes >= 2, `${eyes} glyphs`);

    // ---- offline reload ----
    console.log('\n[offline] cached paint');
    const errorsBeforeOffline = consoleErrors.length;
    // Only the two catalogue endpoints are cut: artwork is allowed to come from
    // the browser's own cache, which a route interceptor would otherwise bypass.
    const external = [];
    const isCatalogue = (url) => url.includes('api.themoviedb.org') || url.includes('api.graphql.imdb.com');
    await page.route('**/*', (route) => {
        const url = route.request().url();
        if (!isCatalogue(url)) {
            void route.continue();
            return;
        }
        external.push(url);
        void route.abort();
    });
    const started = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForHome(page);
    await waitForShelves(page);
    const cachedAt = Date.now() - started;
    const offline = await page.evaluate(() => ({
        error: document.querySelector('[data-testid="home-error"]') !== null,
        loading: document.querySelector('[data-testid="home-loading"]') !== null,
        movies: document.querySelectorAll('[data-testid="shelf-suggested-movies"] [data-testid*="-card-"]').length,
        hero: document.querySelectorAll('[data-testid^="hero-slide-"]').length,
    }));
    check(
        'offline: both shelves paint from the cache',
        offline.movies === 14,
        `${offline.movies} movies in ${cachedAt} ms`,
    );
    check('offline: no error card and no endless spinner', !offline.error && !offline.loading, JSON.stringify(offline));
    check('offline: no catalogue request was attempted', external.length === 0, `${external.length}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'home-offline-1280x800.png') });
    await page.unroute('**/*');

    check(
        'no console errors or page errors (outside the offline run)',
        errorsBeforeOffline === 0,
        consoleErrors.slice(0, 3).join(' | '),
    );

    await browser.close();

    const failed = results.filter((result) => !result.pass);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length > 0) process.exit(1);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
