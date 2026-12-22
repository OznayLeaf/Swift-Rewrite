/**
 * The page side of `scripts/playback-web.mjs`.
 *
 * Bundled by esbuild with the app's own `src/player` modules (and with
 * `./hls-loader` resolved to its `.web` variant, exactly as Metro does), so the
 * measurements describe the shipped player rather than a copy of it.
 *
 * `/swift-core.js` is left external and served as the real bundle, so the
 * provider side is unmodified.
 */

import { resolveSources } from '/swift-core.js';

import { webPlayability } from '../../src/engine/validator';
import { validateSource } from '../../src/engine/validator';
import { browserCaps, browserFetchBytes, playWithFallback } from '../../src/player/web-player';
import type { StreamLike } from '../../src/engine/validator';

interface Media {
    type: string;
    tmdbId: string;
    title: string;
    releaseYear?: string;
    imdbId?: string;
    s?: number;
    e?: number;
}

interface RunConfig {
    media: Media[];
    seed: { label: string; url: string; type: string; media: string }[];
    /** The real control streams, straight from their public origins. */
    control: { hls: string; mp4: string };
    /** The same media from a second origin that refuses CORS. */
    lab: { hls: string; mp4: string };
}

const mediaId = (media: Media) =>
    media.type === 'movie' ? `movie:${media.tmdbId}` : `tv:${media.tmdbId}:s${media.s ?? 1}e${media.e ?? 1}`;

let video: HTMLVideoElement | null = null;

function element(): HTMLVideoElement {
    if (video) return video;
    const created = document.createElement('video');
    created.muted = true;
    created.playsInline = true;
    created.style.cssText = 'position:fixed;left:-480px;top:0;width:320px;height:180px';
    document.body.appendChild(created);
    video = created;
    return created;
}

/** A bare `<video>` attempt, used for the controls and the CORS lab. */
function rawPlay(url: string, timeoutMs = 12000): Promise<{ played: boolean; ms: number; reason: string | null }> {
    return new Promise((resolve) => {
        const el = element();
        const started = performance.now();
        let done = false;
        const finish = (played: boolean, reason: string | null) => {
            if (done) return;
            done = true;
            el.removeEventListener('loadeddata', onLoaded);
            el.removeEventListener('error', onError);
            clearTimeout(timer);
            resolve({ played, ms: Math.round(performance.now() - started), reason });
        };
        const onLoaded = () => finish(true, null);
        const onError = () => finish(false, video?.error ? `video error ${video.error.code}` : 'video error');
        const timer = setTimeout(() => finish(false, `no frame in ${timeoutMs} ms`), timeoutMs);
        el.addEventListener('loadeddata', onLoaded);
        el.addEventListener('error', onError);
        el.src = url;
        void el.play().catch(() => {});
    });
}

window.__run = async (config: RunConfig) => {
    const caps = browserCaps();
    const fetchBytes = browserFetchBytes(8000);
    const results: unknown[] = [];

    const out = document.getElementById('out');
    const say = (text: string) => {
        if (out) out.textContent = text;
    };

    // ---- controls: a known-good HLS and a known-good MP4 -------------------
    say('control: mp4 (element)');
    const mp4 = await rawPlay(config.control.mp4);
    say('control: hls (native element)');
    const nativeHls = await rawPlay(config.control.hls);
    say('control: hls (app player)');
    const hls = await playWithFallback(element(), [{ url: config.control.hls, type: 'hls', quality: 'control' }], {
        timeoutMs: 12000,
    });
    say('control: mp4 (app player)');
    const mp4App = await playWithFallback(element(), [{ url: config.control.mp4, type: 'mp4', quality: 'control' }], {
        timeoutMs: 12000,
    });

    // ---- CORS lab: what changes when the origin refuses CORS --------------
    say('lab: fetch without CORS');
    const labFetch = await (async () => {
        try {
            const response = await fetch(config.lab.mp4, { credentials: 'omit' });
            return { ok: true, status: response.status, note: 'readable' };
        } catch (error) {
            return { ok: false, status: 0, note: String((error as Error)?.message ?? error).slice(0, 120) };
        }
    })();
    const labVideo = await rawPlay(config.lab.mp4);
    const labHls = await playWithFallback(element(), [{ url: config.lab.hls, type: 'hls', quality: 'lab' }], {
        timeoutMs: 10000,
    });

    // ---- every adapter, resolved in the browser ---------------------------
    const adapters: unknown[] = [];
    for (const media of config.media) {
        say(`resolving ${mediaId(media)} in the browser`);
        let providers: Awaited<ReturnType<typeof resolveSources>> = [];
        try {
            // 16 s, not 7: resolution races upstream servers and
            // legitimately takes up to ~12 s (measured 2026-12-17).
            providers = await resolveSources(media, { timeoutMs: 16000 });
        } catch (error) {
            results.push({
                group: 'resolve',
                media: mediaId(media),
                error: String((error as Error)?.message ?? error),
            });
            continue;
        }
        for (const provider of providers.filter((entry) => entry.id.startsWith('ref-'))) {
            // Rank by claimed height first, as the app runtime does
            // (scoreSource): adapters emit servers in their own order, and
            // the first-frame attempts should start from the best claim.
            const sources: StreamLike[] = provider.sources
                .map((source) => ({
                    url: source.url,
                    type: source.type,
                    quality: source.quality,
                }))
                .sort((a, b) => {
                    const ha = Number(/(\d{3,4})/.exec(a.quality ?? '')?.[1] ?? 0);
                    const hb = Number(/(\d{3,4})/.exec(b.quality ?? '')?.[1] ?? 0);
                    return hb - ha;
                });
            const validation = [];
            for (const source of sources.slice(0, 6)) {
                validation.push(await validateSource(source, fetchBytes, { timeoutMs: 8000 }));
            }
            const valid = validation.filter((entry) => entry.valid).length;
            const gate = sources.map((source) => webPlayability(source, caps));

            let playback: Awaited<ReturnType<typeof playWithFallback>> | null = null;
            if (sources.length > 0) {
                say(`playing ${provider.id} ${mediaId(media)}`);
                playback = await playWithFallback(element(), sources, { timeoutMs: 11000, maxSources: 3 });
            }
            adapters.push({
                id: provider.id,
                media: mediaId(media),
                resolved: provider.sources.length,
                resolvedOk: provider.ok,
                error: provider.error,
                valid,
                validations: validation.map((entry) => ({
                    valid: entry.valid,
                    kind: entry.kind,
                    reason: entry.reason,
                    heights: entry.heights,
                })),
                gated: gate.filter((entry) => !entry.playable).map((entry) => entry.reason),
                types: [...new Set(sources.map((source) => source.type))],
                played: Boolean(playback?.played),
                attempt: playback?.played ? (playback.attempts.find((entry) => entry.ok) ?? null) : null,
                attempts: (playback?.attempts ?? []).map((entry) => ({
                    quality: entry.label,
                    type: entry.source.type,
                    phase: entry.phase,
                    ok: entry.ok,
                    ms: entry.ms,
                    reason: entry.reason,
                })),
            });
        }
    }

    // ---- seeded sources: the URL exists, can the browser play it? ---------
    const seeded = [];
    for (const candidate of config.seed) {
        say(`seeded ${candidate.label}`);
        const result = await playWithFallback(
            element(),
            [{ url: candidate.url, type: candidate.type, quality: candidate.label }],
            { timeoutMs: 11000 },
        );
        seeded.push({
            label: candidate.label,
            media: candidate.media,
            type: candidate.type,
            played: Boolean(result.played),
            reason: result.attempts.at(-1)?.reason ?? null,
            ms: result.ms,
        });
    }

    const payload = {
        generatedAt: new Date().toISOString(),
        runtime: navigator.userAgent,
        origin: location.origin,
        nativeSupport: {
            hls: document.createElement('video').canPlayType('application/vnd.apple.mpegurl'),
            mp4: document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'),
            mkv: document.createElement('video').canPlayType('video/x-matroska'),
        },
        caps,
        hlsJs: (window as unknown as { Hls?: { version?: string } }).Hls?.version ?? null,
        controls: {
            mp4,
            nativeHls,
            mp4App: {
                played: Boolean(mp4App.played),
                ms: mp4App.ms,
                attempts: mp4App.attempts.map((entry) => ({ phase: entry.phase, reason: entry.reason })),
            },
            hls: {
                played: Boolean(hls.played),
                ms: hls.ms,
                attempts: hls.attempts.map((entry) => ({ phase: entry.phase, reason: entry.reason, ms: entry.ms })),
            },
        },
        lab: {
            controlledFetch: labFetch,
            fetchBlocked: !labFetch.ok,
            videoMp4WithoutCors: labVideo.played,
            videoMp4Reason: labVideo.reason,
            hlsWithoutCors: labHls.played,
            hlsReason: labHls.attempts.at(-1)?.reason ?? null,
            hlsAttempts: labHls.attempts.map((entry) => ({ phase: entry.phase, reason: entry.reason })),
        },
        adapters,
        seeded,
        results,
    };
    say('done');
    return payload;
};

declare global {
    interface Window {
        __run: (config: RunConfig) => Promise<unknown>;
    }
}
