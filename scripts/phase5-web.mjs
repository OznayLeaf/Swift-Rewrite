/**
 * Phase 5 acceptance run (architecture.md 24, 14, 25.3): Discover on four
 * window sizes — the title, filter button and field, the responsive column
 * maths and card widths, the five-group filter sheet (and the desktop popover),
 * the 320 ms debounce and Enter, the trailing-year rule, the three states, the
 * endless grid filling a short page by itself, and the generation guard under
 * rapid typing.
 *
 *   node scripts/phase5-web.mjs
 *   SWIFT_BASE=http://localhost:8082 node scripts/phase5-web.mjs
 *
 * Screenshots land in docs/phase5/. A failure exits 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'phase5');
const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const SIZES = [
    { name: '390x844', width: 390, height: 844, nav: 0, gutter: 16, columns: 2, gap: 12, touch: true },
    { name: '820x1180', width: 820, height: 1180, nav: 80, gutter: 24, columns: 4, gap: 12, touch: false },
    { name: '1280x800', width: 1280, height: 800, nav: 232, gutter: 32, columns: 6, gap: 16, touch: false },
    { name: '1920x1080', width: 1920, height: 1080, nav: 232, gutter: 40, columns: 8, gap: 16, touch: false },
];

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

function contentWidthFor(size) {
    const available = size.width - size.nav;
    const cap = size.width >= 1440 ? 1600 : size.width >= 1024 ? 1280 : 0;
    return cap > 0 ? Math.min(available, cap) : available;
}

function expectedLeft(size) {
    const content = contentWidthFor(size);
    return size.nav + (size.width - size.nav - content) / 2 + size.gutter;
}

function expectedCell(size) {
    const inner = contentWidthFor(size) - size.gutter * 2;
    return Math.floor((inner - size.gap * (size.columns - 1)) / size.columns);
}

function watch(target) {
    target.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // The mature filter's IMDb lookup is CORS-closed in a browser, and TMDb
        // rate-limits a burst of external-id calls: the app degrades exactly as
        // 12 says it must, so those resource errors are not page failures.
        if (/api\.graphql\.imdb\.com|api\.themoviedb\.org|ERR_FAILED|429/.test(text)) return;
        consoleErrors.push(text);
    });
    target.on('pageerror', (error) => consoleErrors.push(String(error)));
}

async function openDiscover(page, timeout = 120_000) {
    await page.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded', timeout });
    await page.waitForSelector('[data-testid="page-discover"]', { timeout });
}

/** Artwork is a request of its own; a screenshot taken on the first frame is empty. */
async function waitForArtwork(page) {
    await page
        .waitForFunction(
            () => {
                const images = [...document.querySelectorAll('img')];
                if (images.length === 0) return false;
                return images.filter((image) => image.complete && image.naturalWidth > 0).length >= images.length * 0.8;
            },
            undefined,
            { timeout: 30_000 },
        )
        .catch(() => undefined);
    await page.waitForTimeout(500);
}

async function waitForCards(page, minimum = 1, timeout = 120_000) {
    await page.waitForFunction(
        (count) =>
            document.querySelectorAll('[data-testid="discover-grid"] [data-testid^="grid-card-"]').length >= count,
        minimum,
        { timeout },
    );
}

function readCards(page) {
    return page.evaluate(() => {
        const cards = [
            ...document.querySelectorAll(
                '[data-testid="discover-grid"] [data-testid^="grid-card-"]:not([data-testid$="-title"])',
            ),
        ];
        return cards.map((card) => {
            const box = card.getBoundingClientRect();
            const text = card.textContent ?? '';
            return {
                id: card.getAttribute('data-testid'),
                x: Math.round(box.x),
                y: Math.round(box.y),
                width: Math.round(box.width),
                height: Math.round(box.height),
                text,
                movie: text.includes('Movie'),
                show: text.includes('Show'),
                rating: /\d\.\d/.test(text),
            };
        });
    });
}

async function readField(page) {
    return page.evaluate(() => {
        const field = document.querySelector('[data-testid="discover-field"]');
        const input = document.querySelector('[data-testid="discover-search"]');
        const title = [...document.querySelectorAll('[data-testid="page-discover"] *')].find(
            (node) => node.textContent === 'Discover' && node.children.length === 0,
        );
        const button = document.querySelector('[data-testid="discover-filter"]');
        const buttonBox = button?.getBoundingClientRect() ?? null;
        if (!field || !input) return null;
        const box = field.getBoundingClientRect();
        const style = getComputedStyle(field);
        const titleStyle = title ? getComputedStyle(title) : null;
        return {
            field: { x: box.x, y: box.y, width: box.width, height: box.height, radius: style.borderRadius },
            button: buttonBox
                ? { x: buttonBox.x, y: buttonBox.y, width: buttonBox.width, height: buttonBox.height }
                : null,
            borderColor: style.borderTopColor,
            borderWidth: style.borderTopWidth,
            value: input.value,
            focused: document.activeElement === input,
            placeholderVisible: [...document.querySelectorAll('div')].some(
                (node) => node.textContent === 'Search movies and shows',
            ),
            titleSize: titleStyle ? titleStyle.fontSize : null,
            titleWeight: titleStyle ? titleStyle.fontWeight : null,
        };
    });
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch({ channel: process.env.SWIFT_CHROME_CHANNEL ?? 'chrome' });

    // ---------------------------------------------------------- layout ----
    for (const size of SIZES) {
        const context = await browser.newContext({
            viewport: { width: size.width, height: size.height },
            deviceScaleFactor: 1,
            hasTouch: size.touch,
        });
        const page = await context.newPage();
        watch(page);
        await openDiscover(page);
        await waitForCards(page, 20);
        console.log(`[layout] ${size.name}`);

        const cards = await readCards(page);
        const field = await readField(page);
        const left = expectedLeft(size);
        const cell = expectedCell(size);
        const columnsOnFirstRow = cards.filter((card) => Math.abs(card.y - cards[0].y) < 4).length;

        check(
            `${size.name}: title is 34/700`,
            field.titleSize === '34px' && field.titleWeight === '700',
            `${field.titleSize}/${field.titleWeight}`,
        );
        check(
            `${size.name}: the filter button sits at the gutter and the field is 46 high beside it`,
            field.field.height === 46 &&
                field.button?.height === 46 &&
                Math.abs((field.button?.x ?? -1) - left) < 2 &&
                Math.abs(field.field.x - (left + 46 + 8)) < 2,
            `button at ${Math.round(field.button?.x ?? -1)} (gutter ${left}), field at ${Math.round(field.field.x)}`,
        );
        check(
            `${size.name}: the field is 640 wide from medium up, full width on a phone`,
            size.width < 600
                ? field.field.width > 300 && field.field.width < 390
                : field.field.width <= 640 && field.field.width >= 620,
            `${Math.round(field.field.width)}`,
        );
        check(`${size.name}: the field is a 46 pill`, field.field.radius === '23px', field.field.radius);
        check(
            `${size.name}: the filter button is a 46 round control`,
            field.button?.width === 46,
            `${field.button?.width}`,
        );
        check(
            `${size.name}: ${size.columns} columns of ${cell} px cards`,
            columnsOnFirstRow === size.columns && cards.every((card) => Math.abs(card.width - cell) < 1),
            `${columnsOnFirstRow} on the first row, ${cards[0].width} wide`,
        );
        check(
            `${size.name}: every card carries its Movie/Show chip and its star rating when TMDb has one`,
            cards.every((card) => card.movie || card.show) &&
                cards.filter((card) => card.rating).length >= cards.length - 2,
            `${cards.filter((card) => card.rating).length}/${cards.length} rated, ${cards[0].text?.slice(0, 40)}`,
        );
        check(
            `${size.name}: the grid starts at the gutter`,
            Math.abs(cards[0].x - left) < 2,
            `${cards[0].x} vs ${left}`,
        );
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        check(`${size.name}: no horizontal overflow`, overflow <= 0, `${overflow}px`);
        check(
            `${size.name}: the placeholder is shown while the field is empty and unfocused`,
            field.placeholderVisible && !field.focused,
            `visible ${field.placeholderVisible}`,
        );

        await waitForArtwork(page);
        await page.screenshot({ path: path.join(OUT_DIR, `discover-${size.name}.png`), fullPage: false });
        await context.close();
    }

    // ------------------------------------------- filters, on touch ----
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await openDiscover(page);
        await waitForCards(page, 20);
        console.log('[filters] 390x844');

        const dotBefore = await page.evaluate(() => {
            const button = document.querySelector('[data-testid="discover-filter"]');
            return button ? getComputedStyle(button).backgroundColor : null;
        });
        check('an inactive filter button is a surface', dotBefore === 'rgb(22, 22, 27)', dotBefore);

        await page.click('[data-testid="discover-filter"]');
        await page.waitForSelector('[data-testid="filter-panel"]', { timeout: 5000 });
        await page.waitForTimeout(400);

        const groups = await page.evaluate(() =>
            [...document.querySelectorAll('[data-testid^="filter-group-"]')].map((node) =>
                node.getAttribute('data-testid'),
            ),
        );
        check(
            'the sheet has the five groups',
            groups.join(',') ===
                'filter-group-kind,filter-group-genre,filter-group-year,filter-group-rating,filter-group-sort',
            groups.join(','),
        );

        const newCount = await page.evaluate(() =>
            [...document.querySelectorAll('[data-testid^="filter-group-"]')].map(
                (node) => node.querySelectorAll('[data-testid^="filter-"]:not([data-testid^="filter-more"])').length,
            ),
        );
        check('six options are visible at rest', newCount.join(',') === '3,6,6,4,3', newCount.join(','));

        const labels = await page.evaluate(() =>
            [...document.querySelectorAll('[data-testid="filter-group-year"] [data-testid^="filter-year-"]')].map(
                (node) => node.textContent,
            ),
        );
        const thisYear = new Date().getFullYear();
        check(
            'the year group starts with Any, this year and last year',
            labels[0] === 'Any' && labels[1] === String(thisYear) && labels[2] === String(thisYear - 1),
            labels.join(','),
        );

        await page.click('[data-testid="filter-more-genre"]');
        await page.waitForTimeout(200);
        const expanded = await page.evaluate(
            () => document.querySelectorAll('[data-testid="filter-group-genre"] [data-testid^="filter-genre-"]').length,
        );
        check('“See more..” reveals every genre', expanded === 14, `${expanded} pills`);
        await page.click('[data-testid="filter-more-genre"]');
        await page.waitForTimeout(200);
        const collapsed = await page.evaluate(
            () => document.querySelectorAll('[data-testid="filter-group-genre"] [data-testid^="filter-genre-"]').length,
        );
        check('“See less..” folds them away again', collapsed === 6, `${collapsed} pills`);

        await waitForArtwork(page);
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-sheet-390x844.png') });

        await page.click('[data-testid="filter-genre-3"]');
        const selected = await page.evaluate(() => {
            const pill = document.querySelector('[data-testid="filter-genre-3"]');
            return {
                aria: pill?.getAttribute('aria-selected'),
                background: pill ? getComputedStyle(pill).backgroundColor : null,
            };
        });
        check(
            'a picked pill turns white and says so',
            selected.aria === 'true' && selected.background === 'rgb(255, 255, 255)',
            `${selected.aria} ${selected.background}`,
        );

        await page.click('[data-testid="filter-reset"]');
        await page.waitForTimeout(200);
        const reset = await page.evaluate(() => {
            const pill = document.querySelector('[data-testid="filter-genre-0"]');
            return pill?.getAttribute('aria-selected');
        });
        check('Reset restores every group to its first option', reset === 'true', reset);

        await page.click('[data-testid="filter-genre-3"]');
        const request = page.waitForRequest(
            (candidate) => candidate.url().includes('discover/movie') && candidate.url().includes('with_genres=18'),
            { timeout: 60_000 },
        );
        await page.click('[data-testid="filter-apply"]');
        await page.waitForTimeout(700);
        const filteredUrl = (await request).url();
        check(
            'Show results applies the draft and reloads with the genre',
            filteredUrl.includes('vote_average.gte=7.0') &&
                filteredUrl.includes('vote_count.gte=150') &&
                filteredUrl.includes('sort_by=popularity.desc'),
            decodeURIComponent(filteredUrl.split('?')[1] ?? '').slice(0, 120),
        );
        await page.waitForTimeout(1200);
        const activeButton = await page.evaluate(() => {
            const button = document.querySelector('[data-testid="discover-filter"]');
            return button
                ? { aria: button.getAttribute('aria-selected'), background: getComputedStyle(button).backgroundColor }
                : null;
        });
        check(
            'applying closes the sheet and marks the button active',
            (await page.locator('[data-testid="filter-sheet"]').count()) === 0 &&
                activeButton?.aria === 'true' &&
                activeButton?.background === 'rgb(255, 255, 255)',
            `${await page.locator('[data-testid="filter-sheet"]').count()} sheets, ${activeButton?.aria} ${activeButton?.background}`,
        );

        await page.waitForFunction(
            () => document.querySelectorAll('[data-testid="discover-grid"] [data-testid^="grid-card-"]').length > 0,
            undefined,
            { timeout: 60_000 },
        );
        const filteredCards = await readCards(page);
        check(
            'the filtered grid paints results, not the old page',
            filteredCards.length > 0,
            `${filteredCards.length} cards`,
        );

        // Clean up: a fresh page for the search checks below.
        await page.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded' });
        await waitForCards(page, 20);

        // ------------------------------------------------ search ----
        console.log('[search] 390x844');
        await page.click('[data-testid="discover-search"]');
        const focused = await readField(page);
        check(
            'focusing the field shows the accent border and hides the placeholder',
            focused.focused && !focused.placeholderVisible && focused.borderColor === 'rgb(10, 132, 255)',
            `${focused.borderColor} width ${focused.borderWidth}`,
        );

        const searches = [];
        page.on('request', (candidate) => {
            // Only page 1: the grid may append search page 2 on its own (F23).
            if (candidate.url().includes('/search/multi') && candidate.url().includes('page=1'))
                searches.push(candidate.url());
        });
        await page.type('[data-testid="discover-search"]', 'the bear', { delay: 60 });
        await page.waitForTimeout(1500);
        check(
            'a pause of 320 ms sends one search for the whole text',
            new Set(searches).size === 1 && searches[0].includes('query=the%20bear'),
            `${new Set(searches).size} unique page-1 request(s) of ${searches.length}`,
        );

        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        const afterEnter = await page.evaluate(() => ({
            active: document.activeElement?.tagName,
            value: document.querySelector('[data-testid="discover-search"]')?.value,
        }));
        check(
            'Enter searches at once and drops the keyboard',
            afterEnter.active !== 'INPUT' && afterEnter.value === 'the bear',
            `${afterEnter.active} / ${afterEnter.value}`,
        );
        await waitForCards(page, 1, 60_000);
        const bear = await readCards(page);
        check(
            'the search results are the searched title',
            bear.some((card) => /bear/i.test(card.text)),
            bear[0]?.text?.slice(0, 40),
        );
        await waitForArtwork(page);
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-search-390x844.png') });

        // The trailing year is a filter: TMDb gets only the text.
        const yearSearches = [];
        page.on('request', (candidate) => {
            if (candidate.url().includes('/search/multi') && candidate.url().includes('page=1'))
                yearSearches.push(candidate.url());
        });
        await page.fill('[data-testid="discover-search"]', '');
        await page.type('[data-testid="discover-search"]', 'the office 2005', { delay: 40 });
        await page.waitForTimeout(1800);
        check(
            'a trailing year is sent as a filter, not as text',
            yearSearches.length > 0 && yearSearches.every((url) => !url.includes('2005')),
            yearSearches[0] ? decodeURIComponent(yearSearches[0].split('query=')[1] ?? '') : 'no request',
        );
        const yearCards = await readCards(page);
        check(
            'the year filter keeps a match from that year',
            yearCards.length > 0 && yearCards.some((card) => /office/i.test(card.text)),
            `${yearCards.length} cards`,
        );
        await page.fill('[data-testid="discover-search"]', '');
        await page.type('[data-testid="discover-search"]', 'the bear 1999', { delay: 40 });
        await page.waitForSelector('[data-testid="discover-empty"]', { timeout: 60_000 });
        check(
            'a year that has no match yields nothing',
            (await page.locator('[data-testid="discover-empty"]').count()) === 1,
            'empty state',
        );

        // ----------------------------------- rapid typing + race ----
        console.log('[race] rapid typing');
        await page.route('**/search/multi**', async (route) => {
            if (route.request().url().includes('query=alien'))
                await new Promise((resolve) => setTimeout(resolve, 2500));
            await route.continue().catch(() => undefined);
        });
        await page.fill('[data-testid="discover-search"]', '');
        await page.type('[data-testid="discover-search"]', 'alien', { delay: 30 });
        await page.waitForTimeout(400);
        await page.fill('[data-testid="discover-search"]', '');
        await page.type('[data-testid="discover-search"]', 'heat', { delay: 30 });
        await page.waitForTimeout(4000);
        await page.unroute('**/search/multi**');
        const raceCards = await readCards(page);
        check(
            'a slow earlier search cannot overwrite the newer one',
            raceCards.length > 0 && !raceCards.some((card) => /alien/i.test(card.text)),
            `${raceCards.length} cards after “heat”`,
        );

        // ---------------------------------------- empty state ----
        await page.fill('[data-testid="discover-search"]', '');
        await page.type('[data-testid="discover-search"]', 'zzzqqqxxyy', { delay: 20 });
        await page.waitForSelector('[data-testid="discover-empty"]', { timeout: 60_000 });
        const emptyText = await page.textContent('[data-testid="discover-empty"]');
        check(
            'no matches reads with typographic quotes around the query',
            emptyText?.includes('\u201Czzzqqqxxyy\u201D'),
            emptyText ?? '',
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-empty-390x844.png') });

        // ----------------------------------------- endless grid ----
        console.log('[grid] endless 390x844');
        await page.goto(`${BASE}/discover`, { waitUntil: 'domcontentloaded' });
        await waitForCards(page, 20);
        const before = (await readCards(page)).length;
        await page.evaluate(() => {
            const scroller = document.querySelector('[data-testid="page-discover"]');
            scroller.scrollTop = scroller.scrollHeight;
        });
        await page.waitForFunction(
            (count) =>
                document.querySelectorAll('[data-testid="discover-grid"] [data-testid^="grid-card-"]').length > count,
            before,
            { timeout: 60_000 },
        );
        const after = (await readCards(page)).length;
        check('scrolling near the end appends the next page', after > before, `${before} → ${after}`);

        // ----------------------------------------------------- tap ----
        const firstId = after > 0 ? (await readCards(page))[0].id : '';
        await page.click(`[data-testid="${firstId}"]`);
        await page.waitForSelector('[data-testid="page-detail"]', { timeout: 30_000 });
        const url = page.url();
        check('a card opens its Detail page', /\/movie\/|\/tv\//.test(url), url);

        await context.close();
    }

    // ------------------------------------------------- desktop popover ----
    {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        watch(page);
        await openDiscover(page);
        await waitForCards(page, 20);
        console.log('[filters] 1280x800 popover');

        await page.click('[data-testid="discover-filter"]');
        await page.waitForSelector('[data-testid="filter-popover"]', { timeout: 5000 });
        await page.waitForTimeout(300);
        const geometry = await page.evaluate(() => {
            const button = document.querySelector('[data-testid="discover-filter"]');
            const popover = document.querySelector('[data-testid="filter-popover"] div[style*="position: absolute"]');
            const card = [...document.querySelectorAll('[data-testid="filter-popover"] div')].find((node) => {
                const style = getComputedStyle(node);
                return style.position === 'absolute' && style.width === '360px';
            });
            return {
                button: button?.getBoundingClientRect().toJSON() ?? null,
                popover: popover?.getBoundingClientRect().toJSON() ?? null,
                card: card?.getBoundingClientRect().toJSON() ?? null,
                groups: document.querySelectorAll('[data-testid^="filter-group-"]').length,
            };
        });
        check(
            'a pointer-fine desktop window opens the anchored popover instead of the sheet',
            geometry.groups === 5 && geometry.card !== null && Math.abs(geometry.card.width - 360) < 1,
            `card ${geometry.card ? `${Math.round(geometry.card.width)}x${Math.round(geometry.card.height)}` : 'missing'}`,
        );
        check(
            'the popover hangs under the filter button',
            geometry.card !== null &&
                geometry.button !== null &&
                geometry.card.top >= geometry.button.bottom &&
                Math.abs(geometry.card.left - geometry.button.left) < 2,
            geometry.card && geometry.button
                ? `card top ${Math.round(geometry.card.top)} vs button bottom ${Math.round(geometry.button.bottom)}`
                : 'missing',
        );
        await waitForArtwork(page);
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-popover-1280x800.png') });

        await page.click('[data-testid="filter-sort-1"]');
        const sorted = page.waitForRequest(
            (candidate) => candidate.url().includes('discover/movie') && candidate.url().includes('vote_average.desc'),
            { timeout: 60_000 },
        );
        await page.click('[data-testid="filter-apply"]');
        await page.waitForTimeout(700);
        const sortUrl = (await sorted).url();
        check(
            'Top rated sends vote_average.desc with the vote floor',
            sortUrl.includes('vote_count.gte=150') && sortUrl.includes('vote_average.gte=7.0'),
            decodeURIComponent(sortUrl.split('?')[1] ?? '').slice(0, 100),
        );
        await page.waitForTimeout(1500);
        check(
            'the popover closes on Show results',
            (await page.locator('[data-testid="filter-popover"]').count()) === 0,
        );

        // ------------------------------------- auto-fill a short page ----
        await context.close();
    }

    {
        const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
        const page = await context.newPage();
        watch(page);
        console.log('[grid] auto-fill 1920x1080');
        await openDiscover(page);
        await waitForCards(page, 20);
        const start = (await readCards(page)).length;
        // The grid grows page by page until the end is further away than 1200 px.
        let filled = start;
        let stable = 0;
        for (let attempt = 0; attempt < 60; attempt += 1) {
            await page.waitForTimeout(500);
            const now = (await readCards(page)).length;
            if (now === filled) stable += 1;
            else stable = 0;
            filled = now;
            if (stable >= 6) break;
        }
        check(
            'a page shorter than the window fills itself without scrolling',
            filled > start,
            `${start} → ${filled} cards, then still`,
        );
        await waitForArtwork(page);
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-1920x1080.png') });
        await context.close();
    }

    // ----------------------------------------------------- Home shortcut ----
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="home-search"]', { timeout: 120_000 });
        await page.click('[data-testid="home-search"]');
        await page.waitForSelector('[data-testid="page-discover"]', { timeout: 30_000 });
        await page.waitForTimeout(400);
        const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
        check(
            'Home’s search button opens Discover with the field focused',
            focused === 'discover-search',
            `${focused}`,
        );
        await context.close();
    }

    // ------------------------------------------------------ error state ----
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await page.route('**/api.themoviedb.org/**', (route) => route.abort());
        await openDiscover(page);
        await page.waitForSelector('[data-testid="discover-error"]', { timeout: 90_000 });
        const message = await page.textContent('[data-testid="discover-error"]');
        check(
            'a dead network shows one error card with the app’s sentence',
            message.includes("Can't reach TMDb"),
            message ?? '',
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'discover-error-390x844.png') });
        await page.unroute('**/api.themoviedb.org/**');
        await page.click('[data-testid="discover-error"]');
        await waitForCards(page, 1, 90_000);
        const retried = (await readCards(page)).length;
        check('tapping the error card retries and paints the grid', retried > 0, `${retried} cards after retry`);
        await context.close();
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
        path.join(OUT_DIR, 'results.json'),
        JSON.stringify({ at: new Date().toISOString(), passed, total: results.length, results }, null, 2),
    );
    if (passed !== results.length) process.exitCode = 1;
}

await main();
