/**
 * DahmerMovies — rewritten for the portable core (D17).
 *
 * This is an open directory listing, not an API. Flow unchanged: open the title's
 * directory (`/movies/Title (Year)/` or `/tvs/Title/Season%20NN/`), parse the
 * table rows, keep the media files, and hand the file URL to the site's own
 * `p.111477.xyz/bulk?u=` worker.
 *
 * axios became fetch and the TMDb lookup became the media object. Two of the
 * reference adapter's fallback directory spellings are kept (`Season 01` and
 * `Season 1`), because both appear on that server.
 */

import { request } from './http.js';

const DAHMER_MOVIES_API = 'https://a.111477.xyz';
const DAHMER_WORKER_API = 'https://p.111477.xyz/bulk?u=';

const REQUEST_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Referer: `${DAHMER_MOVIES_API}/`,
};

const MEDIA_FILE = /\.(mkv|mp4|avi|webm|m3u8)$/i;

function parseLinks(html) {
    const links = [];
    for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const rowHtml = row[1];
        const anchor = /<a[^>]*href=["']([^"']*)["'][^>]*>([^<]*)<\/a>/i.exec(rowHtml);
        if (!anchor) continue;
        const href = anchor[1];
        const label = anchor[2].trim();
        if (!label || href === '../' || !MEDIA_FILE.test(label)) continue;
        const size = /<td[^>]*>(\d+(?:\.\d+)?\s?[KMGT]B)<\/td>/i.exec(rowHtml)?.[1]?.trim() ?? 'N/A';
        links.push({ text: label, href, size });
    }
    return links;
}

async function fetchDirectory(title, year, season) {
    const cleanTitle = title.replace(/:/g, '');
    const variants =
        season !== null
            ? [
                  `/tvs/${encodeURIComponent(cleanTitle)}/Season%20${season < 10 ? `0${season}` : season}/`,
                  `/tvs/${encodeURIComponent(cleanTitle)}/Season%20${season}/`,
              ]
            : [`/movies/${encodeURIComponent(`${cleanTitle} (${year})`)}/`];

    for (const variant of variants) {
        try {
            const response = await request(`${DAHMER_MOVIES_API}${variant}`, {
                headers: REQUEST_HEADERS,
                timeoutMs: 10000,
            });
            if (response.ok && response.text) return { html: response.text, dirUrl: `${DAHMER_MOVIES_API}${variant}` };
        } catch {
            // try the next spelling
        }
    }
    return null;
}

export async function getDahmermoviesStreams(media) {
    const title = media.title;
    const year = media.releaseYear ? String(media.releaseYear).slice(0, 4) : '';
    if (!title) return [];

    const isSeries = media.type === 'tv';
    const season = isSeries ? (media.s ?? 1) : null;
    const episode = isSeries ? (media.e ?? 1) : null;

    const directory = await fetchDirectory(title, year, season);
    if (!directory) return [];

    let paths = parseLinks(directory.html);

    if (season !== null && episode !== null) {
        const episodeTag = `s${String(season).padStart(2, '0')}e${String(episode).padStart(2, '0')}`;
        const episodeNumber = `e${String(episode).padStart(2, '0')}`;
        const filtered = paths.filter((path) => {
            const name = path.text.toLowerCase();
            return name.includes(episodeTag) || name.includes(episodeNumber);
        });
        if (filtered.length > 0) paths = filtered;
    }

    paths.sort((a, b) => Number(/2160p|4k/i.test(b.text)) - Number(/2160p|4k/i.test(a.text)));

    const isEnglishTitle = /^[a-zA-Z0-9\s?!\-:]+$/.test(title);
    return paths.slice(0, 5).map((path) => {
        let directUrl;
        if (path.href.startsWith('http')) directUrl = path.href;
        else if (path.href.includes('/movies/') || path.href.includes('/tvs/')) {
            directUrl = DAHMER_MOVIES_API + (path.href.startsWith('/') ? '' : '/') + path.href;
        } else {
            directUrl = directory.dirUrl + path.href;
        }
        directUrl = decodeURI(directUrl.replace(/([^:/]\/)\/+/g, '$1'));

        const fileName = path.text;
        const isMulti = /\b(HIN|TAM|TEL|Multi|Dual|DUB|Multi-Audio|MULTI)\b/i.test(fileName);
        const hasEnglishTag = /\b(Eng|English)\b/i.test(fileName);
        const language = isMulti ? 'Multi Audio' : isEnglishTitle && hasEnglishTag ? 'English' : 'Original';

        // `parseLinks` already kept only media files, so the extension is the last label segment.
        const format = (fileName.split('.').pop() ?? '').toUpperCase() || 'LINK';
        const resolution = /\b(2160p|1080p|720p|4[Kk])\b/.exec(fileName)?.[0] ?? '1080p';
        const info = fileName
            .replace(/\.(mkv|mp4|avi|webm|m3u8)$/i, '')
            .replace(/[\[\]()._-]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        return {
            name: `DahmerMovies ${resolution}`,
            labelText: `${resolution} | ${language} | ${path.size} | ${format} | ${info}`,
            url: DAHMER_WORKER_API + encodeURI(directUrl),
            quality: resolution,
            // The file name already said the dub; the engine ranks the English
            // file above an unlabelled one with it (F50).
            audioTracks: language === 'English' ? [{ language: 'English' }] : [],
            headers: {
                'User-Agent': REQUEST_HEADERS['User-Agent'],
                Referer: `${DAHMER_MOVIES_API}/`,
                Accept: '*/*',
                Range: 'bytes=0-',
            },
        };
    });
}
