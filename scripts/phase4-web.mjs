/**
 * Phase 4 acceptance run (architecture.md 24, 15, 25.3): Detail on four window
 * sizes, the desktop two-column page and its sticky poster, the open/close
 * animation, save + toast, the About and Episodes tabs, season switching, the
 * next-episode chain, the watched eye and the backdrop hand-off.
 *
 *   node scripts/phase4-web.mjs
 *   SWIFT_BASE=http://localhost:8082 node scripts/phase4-web.mjs
 *
 * Screenshots land in docs/phase4/. A failure exits 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'phase4');
const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const SIZES = [
    { name: '390x844', width: 390, height: 844, headerH: 460, gutter: 16, nav: 0, titleSize: 30, two: false },
    { name: '820x1180', width: 820, height: 1180, headerH: 520, gutter: 24, nav: 80, titleSize: 30, two: false },
    { name: '1280x800', width: 1280, height: 800, headerH: 560, gutter: 32, nav: 232, titleSize: 36, two: true },
    { name: '1920x1080', width: 1920, height: 1080, headerH: 560, gutter: 40, nav: 232, titleSize: 36, two: true },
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

/** 25.1: content is capped and centred, so the page gutter is measured from the centred edge. */
function contentWidthFor(size) {
    const available = size.width - size.nav;
    const cap = size.width >= 1440 ? 1600 : size.width >= 1024 ? 1280 : 0;
    return cap > 0 ? Math.min(available, cap) : available;
}

async function openDetail(page, kind, id, query = '') {
    await page.goto(`${BASE}/${kind}/${id}${query}`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="page-detail"]', { timeout: 120_000 });
    await page.waitForSelector('[data-testid="detail-play"]', { timeout: 60_000 });
}

async function waitForTitle(page, text) {
    await page.waitForFunction(
        (expected) => document.querySelector('[data-testid="detail-title"]')?.textContent?.includes(expected),
        text,
        { timeout: 60_000 },
    );
}

/** F35: the first frame the page paints, read through a mutation observer. */
function firstFrameOfDetail(page) {
    return page.evaluate(
        () =>
            new Promise((resolve) => {
                const read = () => {
                    const element = document.querySelector('[data-testid="page-detail"]');
                    if (!element) return false;
                    const style = getComputedStyle(element);
                    resolve({ opacity: Number(style.opacity), transform: style.transform });
                    return true;
                };
                if (read()) return;
                const observer = new MutationObserver(() => {
                    if (read()) observer.disconnect();
                });
                observer.observe(document.body, { childList: true, subtree: true });
                setTimeout(() => {
                    observer.disconnect();
                    resolve(null);
                }, 8_000);
            }),
    );
}

async function seedWatched(page) {
    await page.evaluate(async () => {
        const rows = {
            watched: {
                version: 1,
                items: [
                    {
                        id: 1396,
                        kind: 'tv',
                        name: 'Breaking Bad',
                        posterPath: null,
                        season: 1,
                        episode: 1,
                        watchedAt: 2,
                    },
                    {
                        id: 1396,
                        kind: 'tv',
                        name: 'Breaking Bad',
                        posterPath: null,
                        season: 1,
                        episode: 3,
                        watchedAt: 1,
                    },
                ],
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
    const page = await touchContext.newPage();
    watch(page);

    // ---- layout at every breakpoint: Fight Club is deterministic TMDb data ----
    console.log(`\n[layout] ${BASE}`);
    for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        await openDetail(page, 'movie', 550);
        await waitForTitle(page, 'Fight Club');
        await page.waitForTimeout(500);

        const m = await page.evaluate(() => {
            const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
            const text = (selector) => document.querySelector(selector)?.textContent ?? null;
            const titleElement = document.querySelector('[data-testid="detail-title"]');
            const rating = document.querySelector('[data-testid="detail-rating"]');
            return {
                header: rect('[data-testid="detail-header"]'),
                title: rect('[data-testid="detail-title"]'),
                titleText: text('[data-testid="detail-title"]'),
                titleSize: titleElement ? getComputedStyle(titleElement).fontSize : null,
                meta: text('[data-testid="detail-meta"]'),
                cert: text('[data-testid="detail-certification"]'),
                overview: Boolean(document.querySelector('[data-testid="detail-overview"]')),
                about: rect('[data-testid="detail-about"]'),
                genres: text('[data-testid="detail-genres"]'),
                released: text('[data-testid="detail-released"]'),
                ratingValue: text('[data-testid="detail-rating-value"]'),
                ratingCard: rating?.getBoundingClientRect().toJSON() ?? null,
                play: rect('[data-testid="detail-play"]'),
                save: rect('[data-testid="detail-save-pill"]'),
                body: rect('[data-testid="detail-body"]'),
                tabs: [...document.querySelectorAll('[data-testid="detail-tabs"] [data-testid^="tab-"]')].map(
                    (node) => node.textContent,
                ),
                overflow: document.documentElement.scrollWidth - window.innerWidth,
                url: location.pathname,
            };
        });

        const contentWidth = contentWidthFor(size);
        const centredLeft = size.nav + (size.width - size.nav - contentWidth) / 2;
        const bodyWidth = size.two ? Math.min(contentWidth - size.gutter * 2, 1120) : contentWidth;

        check(
            `${size.name}: header ${contentWidth}x${size.headerH}`,
            Boolean(m.header) &&
                Math.round(m.header.width) === Math.round(contentWidth) &&
                Math.round(m.header.height) === size.headerH &&
                Math.round(m.header.x) === Math.round(centredLeft),
            m.header
                ? `${Math.round(m.header.width)}x${Math.round(m.header.height)} at ${Math.round(m.header.x)}`
                : 'missing',
        );
        check(
            `${size.name}: body ${Math.round(bodyWidth)} wide`,
            Boolean(m.body) && Math.round(m.body.width) === Math.round(bodyWidth),
            m.body ? `${Math.round(m.body.width)}` : 'missing',
        );
        check(`${size.name}: no horizontal overflow`, m.overflow <= 0, `${m.overflow}px`);
        check(
            `${size.name}: title ${size.titleSize}/700`,
            m.titleText?.includes('Fight Club') && m.titleSize === `${size.titleSize}px`,
            `${m.titleText} ${m.titleSize}`,
        );
        check(
            `${size.name}: the separator-free meta line and the R chip`,
            m.meta === '1999 \u00B7 8.4 \u00B7 2 h 19 min' && m.cert === 'R',
            `${m.meta} / ${m.cert}`,
        );
        check(`${size.name}: overview is drawn`, m.overview);
        check(
            `${size.name}: About has genres, released and the TMDb rating`,
            Boolean(m.genres?.includes('Drama')) && m.released === '15 Oct 1999' && m.ratingValue === '8.4',
            `${m.genres} / ${m.released} / ${m.ratingValue}`,
        );
        check(
            `${size.name}: rating card is 88 high`,
            Boolean(m.ratingCard) && Math.round(m.ratingCard.height) === 88,
            m.ratingCard ? `${Math.round(m.ratingCard.height)}` : 'missing',
        );
        check(
            `${size.name}: Play is 48 high, Save is ${size.two ? 320 : 140} wide`,
            Boolean(m.play) && Math.round(m.play.height) === 48 && Math.round(m.save.width) === (size.two ? 320 : 140),
            `${m.play ? Math.round(m.play.height) : 'missing'} / ${m.save ? Math.round(m.save.width) : 'missing'}`,
        );
        check(
            `${size.name}: a film has only the About tab`,
            JSON.stringify(m.tabs) === JSON.stringify(['About']),
            JSON.stringify(m.tabs),
        );

        if (size.two) {
            const desktop = await page.evaluate(() => {
                const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
                return {
                    poster: rect('[data-testid="detail-body"] img'),
                    title: rect('[data-testid="detail-title"]'),
                    rating: rect('[data-testid="detail-rating"]'),
                };
            });
            check(
                `${size.name}: two columns — 320x480 poster beside the title`,
                Boolean(desktop.poster) &&
                    Math.round(desktop.poster.width) === 320 &&
                    Math.round(desktop.poster.height) === 480 &&
                    desktop.title.x >= desktop.poster.x + 320,
                desktop.poster
                    ? `poster ${Math.round(desktop.poster.width)}x${Math.round(desktop.poster.height)}, title at ${Math.round(desktop.title.x)}`
                    : 'missing',
            );
            check(
                `${size.name}: the rating card lives in the poster column`,
                Boolean(desktop.rating) && desktop.rating.x === desktop.poster.x,
                desktop.rating ? `${Math.round(desktop.rating.x)}` : 'missing',
            );
        }

        await page.screenshot({ path: path.join(OUT_DIR, `detail-${size.name}.png`) });
    }

    // ---- desktop sticky poster column ----
    console.log('\n[desktop] sticky column 1280x500');
    // A short window and a long season: the right column has to outgrow the
    // poster column before the sticky travel exists at all.
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.goto(`${BASE}/tv/1396`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="season-chip-2"]', { timeout: 120_000 });
    await page.locator('[data-testid="season-chip-2"]').click();
    await page.waitForFunction(
        () => document.querySelector('[data-testid="episode-1"]')?.textContent?.includes('S2E1'),
        undefined,
        { timeout: 60_000 },
    );
    // Clicking a chip scrolls it into view; reset so “before” is the real top.
    await page.evaluate(() => {
        document.querySelector('[data-testid="detail-scroll"]').scrollTop = 0;
    });
    await page.waitForTimeout(500);
    const beforeScroll = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
        return { poster: rect('[data-testid="detail-body"] img'), title: rect('[data-testid="detail-title"]') };
    });
    await page.evaluate(() => {
        document.querySelector('[data-testid="detail-scroll"]').scrollTop = 620;
    });
    await page.waitForTimeout(600);
    const afterScroll = await page.evaluate(() => {
        const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
        return { poster: rect('[data-testid="detail-body"] img'), title: rect('[data-testid="detail-title"]') };
    });
    check(
        'the poster column sticks while the page scrolls',
        Boolean(beforeScroll.poster) &&
            afterScroll.poster.y > -20 &&
            afterScroll.poster.y - afterScroll.title.y > 30 &&
            afterScroll.title.y < beforeScroll.title.y - 400,
        `poster ${Math.round(beforeScroll.poster.y)} → ${Math.round(afterScroll.poster.y)}, title ${Math.round(
            beforeScroll.title.y,
        )} → ${Math.round(afterScroll.title.y)}`,
    );
    await page.evaluate(() => {
        document.querySelector('[data-testid="detail-scroll"]').scrollTop = 0;
    });
    await page.waitForTimeout(300);

    // ---- the backdrop follows the open title (6.5) ----
    console.log('\n[backdrop] detail hand-off');
    const backdrop = await page.evaluate(() => {
        const header = document.querySelector('[data-testid="detail-header"] img')?.getAttribute('src') ?? '';
        const layer = document.querySelector('[data-testid="backdrop"] img')?.getAttribute('src') ?? '';
        const tail = (url) => url.replace(/^.*\/t\/p\/w\d+/, '');
        return { headerTail: tail(header), layerTail: tail(layer) };
    });
    check(
        'the blurred window backdrop is the open title’s artwork',
        Boolean(backdrop.headerTail) && backdrop.headerTail === backdrop.layerTail,
        `${backdrop.headerTail} / ${backdrop.layerTail}`,
    );

    // ---- compact: animation, save + toast, play, Back ----
    console.log('\n[interaction] 390x844');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="shelf-suggested-movies-card-0"]', { timeout: 120_000 });
    const opening = firstFrameOfDetail(page);
    await page.locator('[data-testid="shelf-suggested-movies-card-0"]').click();
    const firstFrame = await opening;
    await page.waitForSelector('[data-testid="page-detail"]', { timeout: 30_000 });
    await page.waitForTimeout(500);
    check(
        'opening lifts the page in from 24 px and a fade',
        firstFrame !== null && (firstFrame.opacity < 0.99 || firstFrame.transform !== 'none'),
        JSON.stringify(firstFrame),
    );
    const openedTitle = await page.locator('[data-testid="detail-title"]').textContent();
    const cardTitle = await page.evaluate(
        () => document.querySelector('[data-testid="shelf-suggested-movies-card-0"]')?.textContent ?? '',
    );
    check(
        'the page opens on the title whose card was tapped',
        Boolean(openedTitle && cardTitle.includes(openedTitle)),
        `${openedTitle} from ${cardTitle.slice(0, 40)}`,
    );

    await page.locator('[data-testid="detail-save-pill"]').click();
    await page.waitForTimeout(200);
    const savedState = await page.evaluate(() => ({
        label: document.querySelector('[data-testid="detail-save-pill"]')?.textContent ?? '',
        toast: document.querySelector('[aria-live="polite"]')?.textContent ?? '',
    }));
    check(
        'Save flips to Saved and toasts “Saved to Watch Later”',
        savedState.label.includes('Saved') && savedState.toast.includes('Saved to Watch Later'),
        `${savedState.label} / ${savedState.toast}`,
    );
    await page.locator('[data-testid="detail-save"]').click();
    await page.waitForTimeout(200);
    const removedState = await page.evaluate(() => ({
        label: document.querySelector('[data-testid="detail-save-pill"]')?.textContent ?? '',
        toast: document.querySelector('[aria-live="polite"]')?.textContent ?? '',
    }));
    check(
        'the header Save removes it and toasts “Removed from Watch Later”',
        removedState.label.includes('Save') &&
            !removedState.label.includes('Saved') &&
            removedState.toast.includes('Removed from Watch Later'),
        `${removedState.label} / ${removedState.toast}`,
    );

    await page.locator('[data-testid="detail-play"]').click();
    await page.waitForTimeout(300);
    const player = await page.evaluate(() => ({
        stub: document.querySelector('[data-testid="player-stub"]')?.textContent ?? '',
    }));
    check('Play opens the player for the film', player.stub.includes('movie/'), player.stub.slice(0, 60));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    check(
        'closing the player returns to the open Detail page',
        (await page.locator('[data-testid="page-detail"]').count()) === 1 &&
            (await page.locator('[data-testid="player-stub"]').count()) === 0,
    );

    const closed = page.evaluate(
        () =>
            new Promise((resolve) => {
                const start = Date.now();
                const samples = [];
                const tick = () => {
                    const element = document.querySelector('[data-testid="page-detail"]');
                    if (!element) {
                        resolve({ gone: true, samples });
                        return;
                    }
                    samples.push(Number(getComputedStyle(element).opacity));
                    if (Date.now() - start > 800) {
                        resolve({ gone: false, samples });
                        return;
                    }
                    setTimeout(tick, 30);
                };
                tick();
            }),
    );
    await page.keyboard.press('Escape');
    const closing = await closed;
    check(
        'closing fades the page out before unmounting it',
        closing.gone && closing.samples.some((opacity) => opacity < 0.99),
        JSON.stringify(closing.samples.slice(0, 5)),
    );
    await page.waitForSelector('[data-testid="page-detail"]', { state: 'detached', timeout: 5_000 });
    check(
        'Back returns to Home and the URL is /',
        (await page.locator('[data-testid="page-home"]').isVisible()) && new URL(page.url()).pathname === '/',
        page.url(),
    );

    // Browser Back does the same thing through the entry the app pushed (7.6).
    await page.locator('[data-testid="shelf-suggested-movies-card-0"]').click();
    await page.waitForSelector('[data-testid="page-detail"]', { timeout: 30_000 });
    check('a card tap pushes /movie/<id>', /^\/movie\/\d+$/.test(new URL(page.url()).pathname), page.url());
    await page.goBack();
    await page.waitForSelector('[data-testid="page-detail"]', { state: 'detached', timeout: 5_000 });
    check(
        'browser Back closes Detail too',
        new URL(page.url()).pathname === '/' && (await page.locator('[data-testid="page-home"]').isVisible()),
        page.url(),
    );

    // ---- a show: Episodes first, chips, rows, the chain, remaining mounted ----
    console.log('\n[episodes] 390x844');
    await page.goto(`${BASE}/tv/1396`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="season-chip-1"]', { timeout: 120_000 });
    await waitForTitle(page, 'Breaking Bad');
    await page.waitForSelector('[data-testid="episode-1"]', { timeout: 60_000 });
    await page.waitForTimeout(400);

    const show = await page.evaluate(() => {
        const chip = (number) =>
            document.querySelector(`[data-testid="season-chip-${number}"]`)?.getAttribute('aria-selected') ?? null;
        const firstRow = document.querySelector('[data-testid="episode-1"]');
        return {
            aboutSelected: document.querySelector('[data-testid="tab-about"]')?.getAttribute('aria-selected'),
            episodesSelected: document.querySelector('[data-testid="tab-episodes"]')?.getAttribute('aria-selected'),
            chips: document.querySelectorAll('[data-testid^="season-chip-"]').length,
            specials: document.querySelector('[data-testid="season-chip-0"]')?.textContent,
            season1: chip(1),
            row: firstRow?.textContent ?? '',
            rowMeta: firstRow?.querySelectorAll('div')[0]?.textContent ?? '',
            cert: document.querySelector('[data-testid="detail-certification"]')?.textContent,
        };
    });
    check(
        'a show opens on Episodes',
        show.episodesSelected === 'true' && show.aboutSelected === 'false',
        `${show.aboutSelected} / ${show.episodesSelected}`,
    );
    check(
        'season chips keep Specials and select Season 1',
        show.chips >= 5 && show.specials === 'Specials' && show.season1 === 'true',
        `${show.chips} chips, specials ${show.specials}, s1 ${show.season1}`,
    );
    check(
        'an episode row reads “Name (number)” with its S/E meta',
        /\(\d+\)/.test(show.row) && show.row.includes('S1E1'),
        show.row.slice(0, 60),
    );
    check('the show carries its TV-MA chip', show.cert === 'TV-MA', String(show.cert));
    await page.screenshot({ path: path.join(OUT_DIR, 'detail-episodes-390x844.png') });

    await page.locator('[data-testid="season-chip-2"]').click();
    await page.waitForFunction(
        () => document.querySelector('[data-testid="episode-1"]')?.textContent?.includes('S2E1'),
        undefined,
        { timeout: 60_000 },
    );
    const season2 = await page.evaluate(() => ({
        selected: document.querySelector('[data-testid="season-chip-2"]')?.getAttribute('aria-selected'),
        rows: document.querySelectorAll('[data-testid="episode-rows"] > *').length,
        meta: document.querySelector('[data-testid="episode-1"]')?.textContent ?? '',
    }));
    check(
        'a chip loads that season’s episodes',
        season2.selected === 'true' && season2.rows >= 10 && season2.meta.includes('S2E1'),
        `${season2.selected}, ${season2.rows} rows`,
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'detail-episodes-season2-390x844.png') });

    await page.locator('[data-testid="episode-5"]').click();
    await page.waitForSelector('[data-testid="player-stub"]', { timeout: 10_000 });
    const chain = await page.evaluate(() => ({
        stub: document.querySelector('[data-testid="player-stub"]')?.textContent ?? '',
        queued: document.querySelector('[data-testid="player-next-count"]')?.textContent ?? '',
    }));
    check(
        'tapping an episode plays it with the rest of the season queued',
        chain.stub.includes('S2E5') && chain.queued.includes('8 more episode'),
        `${chain.stub.slice(0, 50)} / ${chain.queued}`,
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const afterPlayer = await page.evaluate(() => ({
        detail: Boolean(document.querySelector('[data-testid="page-detail"]')),
        season: document.querySelector('[data-testid="season-chip-2"]')?.getAttribute('aria-selected'),
    }));
    check(
        'the Detail page survives the player and keeps its season',
        afterPlayer.detail && afterPlayer.season === 'true',
        JSON.stringify(afterPlayer),
    );

    await page.locator('[data-testid="detail-play"]').click();
    await page.waitForSelector('[data-testid="player-stub"]', { timeout: 10_000 });
    const showWatch = await page.evaluate(
        () => document.querySelector('[data-testid="player-stub"]')?.textContent ?? '',
    );
    check(
        'Watch on a show plays the first episode of the season on screen',
        showWatch.includes('S2E1'),
        showWatch.slice(0, 50),
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    await page.locator('[data-testid="tab-about"]').click();
    await page.waitForTimeout(200);
    const about = await page.evaluate(() => ({
        genres: document.querySelector('[data-testid="detail-genres"]')?.textContent,
        released: document.querySelector('[data-testid="detail-released"]')?.textContent,
        selected: document.querySelector('[data-testid="tab-about"]')?.getAttribute('aria-selected'),
        episodes: Boolean(document.querySelector('[data-testid="detail-episodes"]')),
    }));
    check(
        'the About tab shows the show’s genres and release date',
        about.selected === 'true' && Boolean(about.genres?.length) && Boolean(about.released) && !about.episodes,
        `${about.genres} / ${about.released}`,
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'detail-about-390x844.png') });

    // A deep link can open either tab (7.6).
    await page.goto(`${BASE}/tv/1396?tab=about`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="detail-about"]', { timeout: 120_000 });
    check(
        '?tab=about opens a show on About',
        (await page.locator('[data-testid="tab-about"]').getAttribute('aria-selected')) === 'true',
    );

    // ---- watched eyes come from the store, per exact episode ----
    console.log('\n[watched] seeded eyes');
    await page.goto(`${BASE}/tv/1396`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForSelector('[data-testid="episode-1"]', { timeout: 120_000 });
    await seedWatched(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="episode-3"]', { timeout: 120_000 });
    await page.waitForTimeout(500);
    const eyes = await page.evaluate(() => ({
        one: Boolean(document.querySelector('[data-testid="episode-watched-1"]')),
        two: Boolean(document.querySelector('[data-testid="episode-watched-2"]')),
        three: Boolean(document.querySelector('[data-testid="episode-watched-3"]')),
    }));
    check(
        'finished episodes carry the eye and unfinished ones do not',
        eyes.one && eyes.three && !eyes.two,
        JSON.stringify(eyes),
    );

    // ---- desktop episodes: two columns, and the image sizes ----
    console.log('\n[episodes] 1280x800');
    const mouseContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const mouse = await mouseContext.newPage();
    watch(mouse);
    await mouse.goto(`${BASE}/tv/1396`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await mouse.waitForSelector('[data-testid="episode-2"]', { timeout: 120_000 });
    await mouse.waitForTimeout(500);
    const desktopRows = await mouse.evaluate(() => {
        const first = document.querySelector('[data-testid="episode-1"]')?.getBoundingClientRect().toJSON();
        const second = document.querySelector('[data-testid="episode-2"]')?.getBoundingClientRect().toJSON();
        const still = document.querySelector('[data-testid="episode-1"] img')?.getBoundingClientRect().toJSON();
        const poster = document.querySelector('[data-testid="detail-body"] img')?.getAttribute('src') ?? '';
        const header = document.querySelector('[data-testid="detail-header"] img')?.getAttribute('src') ?? '';
        return { first, second, still, poster, header };
    });
    check(
        'the desktop episode list is a two-column grid of 78-high rows',
        Boolean(desktopRows.first && desktopRows.second) &&
            Math.round(desktopRows.first.y) === Math.round(desktopRows.second.y) &&
            Math.round(desktopRows.first.height) === 78 &&
            desktopRows.second.x > desktopRows.first.x + desktopRows.first.width - 2,
        desktopRows.first
            ? `${Math.round(desktopRows.first.width)} wide, y ${Math.round(desktopRows.first.y)} / ${Math.round(
                  desktopRows.second.y,
              )}`
            : 'missing',
    );
    check(
        'the desktop still is 104x62 and the poster is a w500',
        Boolean(desktopRows.still) &&
            Math.round(desktopRows.still.width) === 104 &&
            Math.round(desktopRows.still.height) === 62 &&
            desktopRows.poster.includes('/w500/'),
        `${desktopRows.still ? `${Math.round(desktopRows.still.width)}x${Math.round(desktopRows.still.height)}` : 'missing'}, ${
            desktopRows.poster
        }`,
    );
    check(
        'the expanded Detail header uses a w1280 backdrop',
        desktopRows.header.includes('/w1280/'),
        desktopRows.header,
    );
    await mouse.screenshot({ path: path.join(OUT_DIR, 'detail-episodes-1280x800.png') });

    await mouse.setViewportSize({ width: 1920, height: 1080 });
    await mouse.waitForTimeout(500);
    await mouse.screenshot({ path: path.join(OUT_DIR, 'detail-episodes-1920x1080.png') });

    check('no console errors or page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

    await browser.close();

    const failed = results.filter((result) => !result.pass);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (failed.length > 0) process.exit(1);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
