/**
 * Phase 6 acceptance run (architecture.md 24, 18, 25.3): Settings on four
 * window sizes — the large title, the centred 720 column, every group and row
 * at its measured height, the section labels — then the spring sheet and the
 * anchored popover, every picker and its options, the switches and their
 * persisted values, the recommendation reloads, the restore row, the hidden
 * Engine Lab behind seven taps, and the web notes and diagnostics copy.
 *
 *   node scripts/phase6-web.mjs
 *   SWIFT_BASE=http://localhost:8082 node scripts/phase6-web.mjs
 *
 * Screenshots land in docs/phase6/. A failure exits 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'phase6');
const BASE = process.env.SWIFT_BASE ?? 'http://localhost:8082';
const PLAYWRIGHT_DIR = process.env.SWIFT_PLAYWRIGHT ?? path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'pw');

const SIZES = [
    { name: '390x844', width: 390, height: 844, nav: 0, gutter: 16, touch: true },
    { name: '820x1180', width: 820, height: 1180, nav: 80, gutter: 24, touch: false },
    { name: '1280x800', width: 1280, height: 800, nav: 232, gutter: 32, touch: false },
    { name: '1920x1080', width: 1920, height: 1080, nav: 232, gutter: 40, touch: false },
];

const results = [];
const consoleErrors = [];
const requests = [];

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
    const cap = size.width >= 1440 ? 1600 : size.width >= 1024 ? 1280 : 0;
    const available = size.width - size.nav;
    return cap > 0 ? Math.min(available, cap) : available;
}

function columnFor(size) {
    return Math.min(720, contentWidthFor(size) - size.gutter * 2);
}

function watch(target) {
    target.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        if (/api\.graphql\.imdb\.com|api\.themoviedb\.org|ERR_FAILED|429/.test(text)) return;
        consoleErrors.push(text);
    });
    target.on('pageerror', (error) => consoleErrors.push(String(error)));
    target.on('request', (request) => {
        if (request.url().includes('api.themoviedb.org/3/')) requests.push(decodeURIComponent(request.url()));
    });
}

async function openSettings(page, timeout = 120_000) {
    await page.goto(`${BASE}/settings`, { waitUntil: 'domcontentloaded', timeout });
    await page.waitForSelector('[data-testid="page-settings"]', { timeout });
    await page.waitForSelector('[data-testid="settings-reveal"]', { timeout });
    await page.waitForTimeout(400);
}

async function box(page, testID) {
    const rect = await page.locator(`[data-testid="${testID}"]`).boundingBox();
    if (!rect) throw new Error(`no box for ${testID}`);
    return rect;
}

async function style(page, testID, property) {
    return page.evaluate(
        ([id, prop]) => {
            const element = document.querySelector(`[data-testid="${id}"]`);
            return element ? getComputedStyle(element)[prop] : null;
        },
        [testID, property],
    );
}

async function label(page, testID) {
    return page.evaluate(
        (id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-label') ?? '',
        testID,
    );
}

async function switchState(page, testID) {
    return page.evaluate(
        (id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-checked'),
        `${testID}-switch`,
    );
}

async function rowValue(page, testID) {
    const value = await label(page, testID);
    const cut = value.indexOf(', ');
    return cut >= 0 ? value.slice(cut + 2) : value;
}

async function openPicker(page, testID) {
    await page.click(`[data-testid="${testID}"]`);
    await page.waitForSelector('[data-testid="picker-list"]', { timeout: 10_000 });
    await page.waitForTimeout(450);
}

async function options(page) {
    return page.evaluate(() =>
        [...document.querySelectorAll('[data-testid^="picker-option-"]')].map((node) => ({
            label: node.textContent ?? '',
            selected: node.getAttribute('aria-selected'),
        })),
    );
}

async function pick(page, index) {
    await page.click(`[data-testid="picker-option-${index}"]`);
}

async function sheetClosed(page, timeout = 4000) {
    await page
        .waitForSelector('[data-testid="settings-sheet-panel"]', { state: 'detached', timeout })
        .catch(() => undefined);
    return (await page.locator('[data-testid="settings-sheet-panel"]').count()) === 0;
}

async function firstRevealOpacity(page) {
    await page.locator('[data-testid="tab-settings"]').first().click();
    for (let attempt = 0; attempt < 60; attempt += 1) {
        const value = await page.evaluate(() => {
            const element = document.querySelector('[data-testid="settings-reveal"]');
            return element ? Number(getComputedStyle(element).opacity) : null;
        });
        if (value !== null) return value;
        await page.waitForTimeout(5);
    }
    return -1;
}

async function clipboard(page) {
    return page.evaluate(() => navigator.clipboard.readText());
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { chromium } = await loadPlaywright();
    const browser = await chromium.launch({ channel: 'chrome' });

    // ----------------------------------------------------------- layout ----
    for (const size of SIZES) {
        console.log(`[settings] ${size.name}`);
        const context = await browser.newContext({
            viewport: { width: size.width, height: size.height },
            ...(size.touch ? { hasTouch: true } : {}),
        });
        const page = await context.newPage();
        watch(page);
        await openSettings(page);

        const title = await box(page, 'settings-title');
        const titleSize = await style(page, 'settings-title', 'fontSize');
        const titleWeight = await style(page, 'settings-title', 'fontWeight');
        check(
            `${size.name}: the title is 34/700 on one line`,
            titleSize === '34px' && Number(titleWeight) === 700 && title.height >= 39 && title.height <= 44,
            `${Math.round(title.height)} high, ${titleSize}/${titleWeight}`,
        );

        const column = columnFor(size);
        const columnBox = await box(page, 'group-content');
        const inner = contentWidthFor(size) - size.gutter * 2;
        const centre = columnBox.x + columnBox.width / 2;
        const expectedCentre = size.nav + (size.width - size.nav) / 2;
        check(
            `${size.name}: the column is ${Math.min(column, inner)} wide and centred`,
            Math.abs(columnBox.width - Math.min(720, inner)) <= 1 && Math.abs(centre - expectedCentre) <= 1,
            `${Math.round(columnBox.width)} wide, centre ${Math.round(centre)} vs ${Math.round(expectedCentre)}`,
        );

        const mature = await box(page, 'setting-mature');
        const autoplay = await box(page, 'setting-autoplay');
        const content = await box(page, 'group-content');
        check(
            `${size.name}: the mature row is 76 and the card exactly its two rows`,
            Math.abs(mature.height - 76) <= 1 &&
                Math.abs(autoplay.height - 62) <= 1 &&
                content.height - (mature.height + autoplay.height) <= 2,
            `${Math.round(mature.height)} + ${Math.round(autoplay.height)} in ${Math.round(content.height)}`,
        );

        const languages = await box(page, 'group-languages');
        check(
            `${size.name}: the language card is two 62 rows`,
            languages.height >= 124 && languages.height <= 126,
            `${Math.round(languages.height)} high`,
        );

        const recommendations = await box(page, 'group-recommendations');
        check(
            `${size.name}: the recommendation card is five rows`,
            recommendations.height >= 310 && recommendations.height <= 312,
            `${Math.round(recommendations.height)} high`,
        );

        const labelStyle = await page.evaluate(() => {
            const labels = [...document.querySelectorAll('div')].filter(
                (node) => node.textContent === 'CONTENT' && node.children.length === 0,
            );
            const element = labels[0];
            if (!element) return null;
            const style = getComputedStyle(element);
            return { size: style.fontSize, weight: style.fontWeight, spacing: style.letterSpacing };
        });
        check(
            `${size.name}: a section label is 11/600 with 1.4 tracking`,
            labelStyle?.size === '11px' && Number(labelStyle?.weight) === 600 && labelStyle?.spacing === '1.4px',
            labelStyle ? `${labelStyle.size}/${labelStyle.weight} ${labelStyle.spacing}` : 'missing',
        );

        const radiusValue = await style(page, 'group-content', 'borderRadius');
        check(`${size.name}: a group has a 16 radius`, radiusValue === '16px', `${radiusValue}`);

        const values = {
            quality: await rowValue(page, 'setting-quality'),
            audio: await rowValue(page, 'setting-audio'),
            captions: await rowValue(page, 'setting-captions'),
            rating: await rowValue(page, 'setting-rating'),
            market: await rowValue(page, 'setting-market'),
            ranking: await rowValue(page, 'setting-ranking'),
            variety: await rowValue(page, 'setting-variety'),
        };
        check(
            `${size.name}: every row prints the shipped value`,
            values.quality === 'Auto' &&
                values.audio === 'Auto' &&
                values.captions === 'Off' &&
                values.rating === '7.0+' &&
                values.market === 'US, then UK' &&
                values.ranking === 'Balanced' &&
                values.variety === 'Up to 2 per genre',
            Object.values(values).join(' · '),
        );

        const switches = {
            mature: await switchState(page, 'setting-mature'),
            autoplay: await switchState(page, 'setting-autoplay'),
            anime: await switchState(page, 'setting-anime'),
            animations: await switchState(page, 'setting-animations'),
        };
        check(
            `${size.name}: the switches start on, on, on and off`,
            switches.mature === 'true' &&
                switches.autoplay === 'true' &&
                switches.animations === 'true' &&
                switches.anime === 'false',
            JSON.stringify(switches),
        );

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        check(`${size.name}: no horizontal overflow`, overflow <= 0, `${overflow}px`);

        const footer = await page.textContent('[data-testid="settings-version"]');
        check(
            `${size.name}: the footer names the build and the version`,
            (footer ?? '').includes('Swift · personal build') && (footer ?? '').includes('v1.0.0'),
            footer ?? '',
        );

        await page.screenshot({ path: path.join(OUT_DIR, `settings-${size.name}.png`) });
        await context.close();
    }

    // ------------------------------------------------------------ sheet ----
    {
        console.log('[settings] sheet 390x844');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        const page = await context.newPage();
        watch(page);
        await openSettings(page);

        await openPicker(page, 'setting-quality');
        await page.waitForTimeout(900);
        const panel = await box(page, 'settings-sheet-panel');
        const optionsList = await options(page);
        const title = await page.textContent('[data-testid="settings-picker"]');
        check(
            'the quality row opens a sheet with its eight options',
            optionsList.length === 8 && (title ?? '').includes('Video quality'),
            `${optionsList.length} options`,
        );
        check(
            'the sheet starts on Auto',
            optionsList[0]?.label === 'Auto' && optionsList[0]?.selected === 'true',
            `${optionsList[0]?.label}/${optionsList[0]?.selected}`,
        );
        check(
            'only as tall as it needs to be (at most 72 % of the window)',
            panel.height <= 844 * 0.72 + 1 && panel.height > 250,
            `${Math.round(panel.height)} high`,
        );
        check(
            'the panel sits on the bottom edge',
            Math.abs(panel.y + panel.height - 844) <= 2,
            `${Math.round(panel.y + panel.height)}`,
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'settings-quality-sheet-390x844.png') });

        await pick(page, 4);
        await page.waitForTimeout(600);
        check('picking 720p prints it on the row', (await rowValue(page, 'setting-quality')) === '720p');
        check('and the sheet springs away', await sheetClosed(page));
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="page-settings"]', { timeout: 120_000 });
        await page.waitForTimeout(400);
        check('the pick survives a reload', (await rowValue(page, 'setting-quality')) === '720p');

        await openPicker(page, 'setting-audio');
        const audio = await options(page);
        check(
            'the audio sheet lists Auto and the 72 languages, English and Italian first',
            audio.length === 73 &&
                audio[0]?.label === 'Auto' &&
                audio[1]?.label === 'English' &&
                audio[2]?.label === 'Italian',
            `${audio.length}: ${audio
                .slice(0, 3)
                .map((o) => o.label)
                .join(', ')}`,
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'settings-audio-sheet-390x844.png') });
        await pick(page, 2);
        await page.waitForTimeout(600);
        check('picking Italian prints it on the audio row', (await rowValue(page, 'setting-audio')) === 'Italian');

        await openPicker(page, 'setting-captions');
        const captions = await options(page);
        check(
            'the caption sheet starts on Off and lists every language',
            captions[0]?.label === 'Off' && captions.length === 73,
            `${captions.length}`,
        );
        await pick(page, 1);
        await page.waitForTimeout(600);
        check(
            'picking English prints it on the captions row',
            (await rowValue(page, 'setting-captions')) === 'English',
        );

        await openPicker(page, 'setting-quality');
        await page.mouse.click(195, 80);
        check('a tap above the sheet closes it', await sheetClosed(page));

        await openPicker(page, 'setting-quality');
        await page.keyboard.press('Escape');
        check('Esc closes the sheet too', await sheetClosed(page));

        await context.close();
    }

    // ------------------------------------------------------ recommendations ----
    {
        console.log('[settings] recommendations 390x844');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await openSettings(page);

        await openPicker(page, 'setting-rating');
        const ratings = await options(page);
        check(
            'the minimum-rating picker offers four floors',
            ratings.length === 4 && ratings.map((option) => option.label).join(',') === '6.5+,7.0+,7.5+,8.0+',
            ratings.map((option) => option.label).join(' '),
        );
        const before = requests.length;
        await pick(page, 3);
        await page.waitForTimeout(2500);
        check('picking 8.0+ prints it on the row', (await rowValue(page, 'setting-rating')) === '8.0+');
        check(
            'and the pages ask TMDb again with the 8.0 floor',
            requests.slice(before).some((url) => url.includes('vote_average.gte=8')),
            requests
                .slice(before)
                .find((url) => url.includes('vote_average.gte'))
                ?.slice(0, 80) ?? 'no request',
        );

        await openPicker(page, 'setting-market');
        const markets = await options(page);
        check(
            'the market picker offers the four market orders',
            markets.map((option) => option.label).join(',') === 'US, then UK,US only,UK only,UK, then US',
            markets.map((option) => option.label).join(' · '),
        );
        await pick(page, 2);
        await page.waitForTimeout(500);
        check('picking UK only prints it on the markets row', (await rowValue(page, 'setting-market')) === 'UK only');

        await openPicker(page, 'setting-ranking');
        const rankings = await options(page);
        check(
            'the ranking picker offers the three weight mixes',
            rankings.map((option) => option.label).join(',') === 'Balanced,Popular now,Newest first',
            rankings.map((option) => option.label).join(' · '),
        );
        await pick(page, 2);
        await page.waitForTimeout(500);
        check(
            'picking Newest first prints it on the ranking row',
            (await rowValue(page, 'setting-ranking')) === 'Newest first',
        );

        await openPicker(page, 'setting-variety');
        const varieties = await options(page);
        check(
            'the variety picker offers the three caps',
            varieties.map((option) => option.label).join(',') === 'Up to 2 per genre,No cap,1 per genre',
            varieties.map((option) => option.label).join(' · '),
        );
        await pick(page, 2);
        await page.waitForTimeout(500);
        check(
            'picking 1 per genre prints it on the variety row',
            (await rowValue(page, 'setting-variety')) === '1 per genre',
        );

        await page.click('[data-testid="setting-anime-switch"]');
        await page.waitForTimeout(300);
        check('Include anime toggles on', (await switchState(page, 'setting-anime')) === 'true');

        await page.click('[data-testid="setting-restore"]');
        await page.waitForTimeout(700);
        const restored = {
            rating: await rowValue(page, 'setting-rating'),
            market: await rowValue(page, 'setting-market'),
            ranking: await rowValue(page, 'setting-ranking'),
            variety: await rowValue(page, 'setting-variety'),
            anime: await switchState(page, 'setting-anime'),
        };
        check(
            'Restore puts the five recommendation values back',
            restored.rating === '7.0+' &&
                restored.market === 'US, then UK' &&
                restored.ranking === 'Balanced' &&
                restored.variety === 'Up to 2 per genre' &&
                restored.anime === 'false',
            JSON.stringify(restored),
        );

        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="page-settings"]', { timeout: 120_000 });
        await page.waitForTimeout(400);
        check(
            'the restored values survive a reload',
            (await rowValue(page, 'setting-rating')) === '7.0+' &&
                (await rowValue(page, 'setting-market')) === 'US, then UK',
        );

        await context.close();
    }

    // ----------------------------------------------------------- toggles ----
    {
        console.log('[settings] toggles 390x844');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await openSettings(page);

        const before = requests.length;
        await page.click('[data-testid="setting-mature-switch"]');
        await page.waitForTimeout(2500);
        check('Block mature content toggles off', (await switchState(page, 'setting-mature')) === 'false');
        const after = requests.slice(before);
        const lists = after.filter((url) => /\/3\/(movie|tv|trending)\//.test(url));
        check(
            'and the shelves ask TMDb again without the mature filter',
            lists.length >= 3,
            `${after.length} requests, ${lists.length} list requests`,
        );

        await page.click('[data-testid="setting-autoplay-switch"]');
        await page.waitForTimeout(300);
        check('Autoplay next episode toggles off', (await switchState(page, 'setting-autoplay')) === 'false');
        // The 200 ms debounce has to reach IndexedDB before the reload tears it down.
        await page.waitForTimeout(800);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="page-settings"]', { timeout: 120_000 });
        await page.waitForTimeout(400);
        check(
            'both switches keep their saved state across a reload',
            (await switchState(page, 'setting-mature')) === 'false' &&
                (await switchState(page, 'setting-autoplay')) === 'false',
        );
        await page.click('[data-testid="setting-mature-switch"]');
        await page.click('[data-testid="setting-autoplay-switch"]');
        await page.waitForTimeout(300);

        await context.close();
    }

    // -------------------------------------------------------- animations ----
    {
        console.log('[settings] animations');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        const page = await context.newPage();
        watch(page);
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="home-search"]', { timeout: 120_000 });
        const animating = await firstRevealOpacity(page);
        await page.waitForTimeout(500);
        const settled = await page.evaluate(() => {
            const element = document.querySelector('[data-testid="settings-reveal"]');
            return element ? Number(getComputedStyle(element).opacity) : null;
        });
        check(
            'with animations on the page fades in from below 1',
            animating >= 0 && animating < 1 && settled === 1,
            `${animating.toFixed(2)} → ${settled}`,
        );

        await page.click('[data-testid="setting-animations-switch"]');
        await page.waitForTimeout(300);
        check('Animations toggles off', (await switchState(page, 'setting-animations')) === 'false');
        // Let the 200 ms debounce reach IndexedDB before the next document reads it.
        await page.waitForTimeout(800);
        // Reloading /settings would already mount the page; start from Home again
        // so the first Settings mount is the one being sampled.
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="home-search"]', { timeout: 120_000 });
        const instant = await firstRevealOpacity(page);
        check('with animations off the page is painted at full opacity at once', instant === 1, `${instant}`);
        await page.click('[data-testid="tab-settings"]').catch(() => undefined);
        await page.waitForTimeout(300);
        await page.click('[data-testid="setting-animations-switch"]').catch(() => undefined);
        await context.close();
    }

    // ------------------------------------------------------------- popover ----
    {
        console.log('[settings] popover 1280x800');
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false });
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        const page = await context.newPage();
        watch(page);
        // Headless Chrome reports `(hover: hover) and (pointer: fine)` as false;
        // emulate the desktop pointer so the page takes the popover branch.
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia', {
            features: [
                { name: 'hover', value: 'hover' },
                { name: 'pointer', value: 'fine' },
            ],
        });
        await openSettings(page);

        const row = await box(page, 'setting-rating');
        await page.click('[data-testid="setting-rating"]');
        await page.waitForSelector('[data-testid="settings-popover-card"]', { timeout: 10_000 });
        await page.waitForTimeout(400);
        const card = await box(page, 'settings-popover-card');
        check(
            'a pointer-fine window opens the anchored popover, not the sheet',
            (await page.locator('[data-testid="settings-sheet-panel"]').count()) === 0,
        );
        check('the popover is 320 wide', Math.abs(card.width - 320) <= 1, `${Math.round(card.width)}`);
        const below = Math.abs(card.y - (row.y + row.height + 8)) <= 2;
        const above = Math.abs(card.y + card.height - (row.y - 8)) <= 2;
        check(
            'it hangs under the row, or flips above when the window has no room',
            below || above,
            below
                ? `below at ${Math.round(card.y)}`
                : above
                  ? `flipped above at ${Math.round(card.y)}`
                  : `card ${Math.round(card.y)} height ${Math.round(card.height)} vs row ${Math.round(row.y)}..${Math.round(row.y + row.height)}`,
        );
        const optionsList = await options(page);
        check('with the same four option rows', optionsList.length === 4, `${optionsList.length}`);
        await page.screenshot({ path: path.join(OUT_DIR, 'settings-popover-1280x800.png') });

        await pick(page, 2);
        await page.waitForTimeout(400);
        check('picking 7.5+ prints it on the row', (await rowValue(page, 'setting-rating')) === '7.5+');
        check('and the popover closes', (await page.locator('[data-testid="settings-popover-card"]').count()) === 0);

        await page.click('[data-testid="setting-rating"]');
        await page.waitForSelector('[data-testid="settings-popover-card"]', { timeout: 10_000 });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        check('Esc closes the popover', (await page.locator('[data-testid="settings-popover-card"]').count()) === 0);

        await context.close();
    }

    // ------------------------------------------------------------- system ----
    {
        console.log('[settings] system 390x844');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        const page = await context.newPage();
        watch(page);
        await openSettings(page);

        const engine = await page.textContent('[data-testid="setting-engine"]');
        check(
            'the engine row reports Unavailable and the core hash',
            (engine ?? '').includes('Unavailable') && /core [0-9a-f]{7}/.test(engine ?? ''),
            engine ?? '',
        );
        const updates = await page.textContent('[data-testid="setting-updates"]');
        check('the updates row names the version', (updates ?? '').includes('Version 1.0.0'), updates ?? '');

        const note = await page.evaluate(() => {
            const text = [...document.querySelectorAll('div')].find((node) =>
                (node.textContent ?? '').startsWith(
                    'Your watch progress and preferences are stored on this device only',
                ),
            );
            return text?.textContent ?? null;
        });
        check(
            'the web shows the honest persistence note',
            (note ?? '').includes('Clearing site data or browser storage removes them.'),
            note ? 'note found' : 'missing',
        );

        await page.click('[data-testid="setting-diagnostics"]');
        await page.waitForTimeout(400);
        const copied = await clipboard(page);
        check(
            'Copy diagnostics writes the version, the engine and the settings',
            copied.includes('Swift 1.0.0') && copied.includes('engine Unavailable') && copied.includes('"blockMature"'),
            copied.split('\n').slice(0, 3).join(' | '),
        );

        for (let tap = 0; tap < 6; tap += 1) {
            await page.click('[data-testid="settings-version"]');
        }
        await page.waitForTimeout(300);
        check(
            'six taps on the version do not open the Lab',
            (await page.locator('[data-testid="engine-lab"]').count()) === 0,
        );
        await page.waitForTimeout(1600);
        for (let tap = 0; tap < 7; tap += 1) {
            await page.click('[data-testid="settings-version"]');
        }
        await page.waitForSelector('[data-testid="engine-lab"]', { timeout: 10_000 });
        check('seven taps open the hidden Engine Lab', true);
        const labTitle = await page.textContent('[data-testid="engine-lab"]');
        const labRows = await page.locator('[data-testid^="lab-"]').count();
        check(
            'the Lab lists all 28 providers and the allowed count',
            (labTitle ?? '').includes('Engine Lab') &&
                (labTitle ?? '').includes('1 of 28 providers allowed') &&
                labRows >= 28,
            `${labRows} nodes: ${(labTitle ?? '').slice(0, 90)}`,
        );
        await page.screenshot({ path: path.join(OUT_DIR, 'settings-lab-390x844.png') });

        await page.click('[data-testid="lab-copy"]');
        await page.waitForTimeout(400);
        const matrix = await clipboard(page);
        check(
            'Copy JSON writes the measured matrix',
            matrix.includes('"providers"') && matrix.includes('"platform": "web"'),
            matrix.slice(0, 40),
        );

        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        check('Esc closes the Lab', (await page.locator('[data-testid="engine-lab"]').count()) === 0);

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
