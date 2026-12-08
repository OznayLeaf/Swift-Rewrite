/**
 * CastleTV track dump (2026-12-08).
 *
 * The adapter asks `getVideo2` per language track from the episode's `tracks`
 * array. When that array is filtered out (or every per-track request comes back
 * empty) it falls back to the shared, unlabelled `videoUrl` — which is why a
 * title can show ten 720p rows and no language on any of them. This script
 * prints the raw `tracks`, then each track × resolution result, so the adapter's
 * choice can be checked against the API instead of guessed.
 *
 *   node scripts/castletv-tracks.mjs 550              # movie
 *   node scripts/castletv-tracks.mjs 1399 1 1         # series S1E1
 *
 * Read-only: it fetches and prints.
 */
import { createDecipheriv } from 'node:crypto';

const BASE = 'https://api.hlowb.com';
const PKG = 'com.external.castle';
const CHANNEL = 'IndiaA';
const CLIENT = '1';
const LANG = 'en-US';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36';

const API_HEADERS = {
    'User-Agent': UA,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: BASE,
};

const safeParse = (payload) => JSON.parse(payload.replace(/([:{[,]\s*)(\d{16,})/g, '$1"$2"'));

function deriveKey(securityKey) {
    const keyBytes = Buffer.from(securityKey, 'base64');
    const combined = Buffer.concat([keyBytes, Buffer.from('T!BgJB', 'utf8')]);
    if (combined.length < 16) return Buffer.concat([combined, Buffer.alloc(16 - combined.length, 0)]);
    return combined.subarray(0, 16);
}

function decrypt(cipherText, securityKey) {
    const key = deriveKey(securityKey);
    const decipher = createDecipheriv('aes-128-cbc', key, key);
    decipher.setAutoPadding(true);
    return Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64')), decipher.final()]).toString('utf8');
}

async function call(url, init = {}) {
    const response = await fetch(url, {
        ...init,
        headers: { ...API_HEADERS, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 80)}`);
    return text;
}

async function cipherOf(text) {
    const trimmed = text.trim();
    try {
        const parsed = JSON.parse(trimmed);
        if (parsed.data && typeof parsed.data === 'string') return parsed.data.trim();
    } catch {
        // Raw cipher body.
    }
    return trimmed;
}

const unwrap = (payload) =>
    payload && payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
        ? payload.data
        : payload;

const [tmdb, seasonArg, episodeArg] = process.argv.slice(2);
if (!tmdb) {
    console.error('usage: node scripts/castletv-tracks.mjs <tmdbId> [season] [episode]');
    process.exit(1);
}

const title = process.env.CASTLE_TITLE ?? (tmdb === '550' ? 'Fight Club 1999' : '');
if (!title) {
    console.error('set CASTLE_TITLE="<title> <year>" so the search can match (the app passes TMDb metadata in)');
    process.exit(1);
}

const key = JSON.parse(
    await call(`${BASE}/v0.1/system/getSecurityKey/1?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}`),
).data;
console.log(`key ${key}`);

const searchParams = new URLSearchParams({
    channel: CHANNEL,
    clientType: CLIENT,
    keyword: title,
    lang: LANG,
    mode: '1',
    packageName: PKG,
    page: '1',
    size: '30',
});
const search = unwrap(
    safeParse(
        decrypt(await cipherOf(await call(`${BASE}/film-api/v1.1.0/movie/searchByKeyword?${searchParams}`)), key),
    ),
);
const rows = search.rows ?? [];
console.log(
    `search rows ${rows.length}: ${rows
        .slice(0, 5)
        .map((row) => `${row.id}=${row.title}`)
        .join(', ')}`,
);
const match = rows[0];
if (!match) process.exit(0);

let details = unwrap(
    safeParse(
        decrypt(
            await cipherOf(
                await call(
                    `${BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&movieId=${match.id}&packageName=${PKG}`,
                ),
            ),
            key,
        ),
    ),
);
let activeId = String(match.id);

if (seasonArg) {
    const season = Number(seasonArg);
    const entry = (details.seasons ?? []).find((row) => row.number === season);
    if (entry?.movieId && String(entry.movieId) !== activeId) {
        activeId = String(entry.movieId);
        details = unwrap(
            safeParse(
                decrypt(
                    await cipherOf(
                        await call(
                            `${BASE}/film-api/v1.9.9/movie?channel=${CHANNEL}&clientType=${CLIENT}&lang=${LANG}&movieId=${activeId}&packageName=${PKG}`,
                        ),
                    ),
                    key,
                ),
            ),
        );
    }
}

const episodes = details.episodes ?? [];
const episode = seasonArg ? episodes.find((row) => row.number === Number(episodeArg ?? 1)) : episodes[0];
console.log(`episode id ${episode?.id} number ${episode?.number} tracks ${(episode?.tracks ?? []).length}`);
for (const track of episode?.tracks ?? []) {
    console.log(
        `  track languageId=${track.languageId} name=${JSON.stringify(track.languageName ?? '')} abbr=${JSON.stringify(
            track.abbreviate ?? '',
        )} individual=${track.existIndividualVideo}`,
    );
}

const body = (resolution, languageId) =>
    JSON.stringify({
        mode: '1',
        appMarket: 'GuanWang',
        clientType: CLIENT,
        woolUser: 'false',
        apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
        androidVersion: '13',
        movieId: activeId,
        episodeId: String(episode?.id ?? ''),
        ...(languageId == null ? {} : { languageId }),
        isNewUser: 'true',
        resolution: String(resolution),
        packageName: PKG,
    });

const videoUrl = `${BASE}/film-api/v2.0.1/movie/getVideo2?clientType=${CLIENT}&packageName=${PKG}&channel=${CHANNEL}&lang=${LANG}`;

async function video(resolution, languageId) {
    try {
        const raw = await call(videoUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body(resolution, languageId),
        });
        const data = unwrap(safeParse(decrypt(await cipherOf(raw), key)));
        const videos = data.videos ?? [];
        return {
            videos: videos.length,
            url: (data.videoUrl ?? videos[0]?.url ?? '').slice(0, 60),
            quality: videos[0]?.resolutionDescription ?? data.resolutionDescription ?? '',
            subtitles: (data.subtitles ?? []).length,
        };
    } catch (error) {
        return { error: String(error).slice(0, 60) };
    }
}

console.log('\nshared (no languageId):');
for (const resolution of [4, 3, 2, 1]) {
    const result = await video(resolution);
    console.log(`  res${resolution} ${JSON.stringify(result)}`);
}

for (const track of episode?.tracks ?? []) {
    console.log(`\ntrack ${track.languageId} ${track.languageName ?? ''}:`);
    for (const resolution of [4, 3, 2, 1]) {
        const result = await video(resolution, String(track.languageId));
        console.log(`  res${resolution} ${JSON.stringify(result)}`);
    }
}
