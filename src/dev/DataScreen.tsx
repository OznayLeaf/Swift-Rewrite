/**
 * The Phase 2 data probe (architecture.md 24, Phase 2 acceptance).
 *
 * It lives with the other dev screens and is never imported by the app, so
 * `npm run check:bundles` can prove the marker below is absent from both release
 * bundles. It is mounted by pointing `index.ts` at it for a measurement run.
 *
 * It prints, in order: the storage backend, the settings in force, a ranked Home
 * list for films and shows with the mature filter off and on, the live TMDb
 * timings (cold and warm) for a list, a detail with its certification, a season
 * and the external id, the IMDb outcome, and the store counts.
 */

import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { key, type Title } from '../data/models';
import { mature } from '../data/mature';
import { HOME_MARKET_BONUS, TRENDING_BONUS, configFrom, rankFeeds } from '../data/recommend';
import { tmdb } from '../data/tmdb/client';
import { regionsFor, regionalPopular, todayIso, trending } from '../data/tmdb/requests';
import { flushAll } from '../storage/envelope';
import { kv } from '../storage/kv';
import { progress, saveProgress } from '../storage/progressStore';
import { addSaved, saved } from '../storage/savedStore';
import { useSettings, type Settings } from '../storage/settings';
import { hasTitle, markWatched, watched } from '../storage/watchedStore';

export const DATA_MARKER = 'swift-data-probe';

type Log = (line: string) => void;

async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
    const started = Date.now();
    const value = await work();
    return { value, ms: Date.now() - started };
}

function count(titles: readonly Title[]): number {
    return titles.length;
}

async function homeList(log: Log, kind: 'movie' | 'tv', settings: Settings, withFilter: boolean): Promise<Title[]> {
    const cfg = configFrom(settings.recommendation);
    const day = todayIso();
    const regions = regionsFor(settings.recommendation.market);
    const pools: Title[][] = [];

    for (const region of regions) {
        const cold = await timed(() => tmdb.list(regionalPopular(kind, region, cfg.minRating, day), 1));
        log(`${kind} ${region}: ${count(cold.value.titles)} items ${cold.ms} ms (cold)`);
        const warm = await timed(() => tmdb.list(regionalPopular(kind, region, cfg.minRating, day), 1));
        log(`${kind} ${region}: ${count(warm.value.titles)} items ${warm.ms} ms (warm)`);
        pools.push(cold.value.titles);
    }

    const hot = await timed(() => tmdb.list(trending(kind), 1));
    log(`${kind} trending: ${count(hot.value.titles)} items ${hot.ms} ms (cold)`);

    const total = pools.reduce((sum, pool) => sum + pool.length, 0) + hot.value.titles.length;
    let filteredPools = pools;
    let filteredHot = hot.value.titles;

    if (withFilter && settings.blockMature) {
        const matured = await timed(async () => {
            const nextPools = await mature.filterPools(tmdb, pools);
            const nextHot = await mature.filter(tmdb, hot.value.titles);
            return { nextPools, nextHot };
        });
        filteredPools = matured.value.nextPools;
        filteredHot = matured.value.nextHot;
        const kept = filteredPools.reduce((sum, pool) => sum + pool.length, 0) + filteredHot.length;
        log(`mature ${kind}: kept ${kept} of ${total} in ${matured.ms} ms (degraded=${String(mature.degraded())})`);
    } else {
        log(`mature ${kind}: off, ${total} of ${total}`);
    }

    const ranked = rankFeeds(
        [
            ...filteredPools.map((titles, index) => ({ titles, bonus: index === 0 ? HOME_MARKET_BONUS : 0 })),
            { titles: filteredHot, bonus: TRENDING_BONUS },
        ],
        10,
        cfg,
        { today: day, year: new Date().getFullYear(), watched: { hasTitle } },
    );

    log(`ranked ${kind} (${ranked.length}):`);
    ranked.forEach((title, index) => {
        log(
            `  ${index + 1}. ${title.name} (${title.year ?? '----'}) ${title.rating.toFixed(1)} ${key(title.kind, title.id)}`,
        );
    });
    return ranked;
}

async function probe(log: Log): Promise<void> {
    // The app gates its first paint on this (9.3); the probe waits the same way
    // so its first line reports hydrated stores, not the empty pre-ready state.
    await kv.ready;
    const settings = useSettings.getState().settings;
    log(`${DATA_MARKER} platform=${Platform.OS}`);
    log(`kv persistent=${String('persistent' in kv ? Boolean(kv.persistent) : true)}`);
    log(
        `settings: blockMature=${String(settings.blockMature)} autoplay=${String(settings.autoplay)} animations=${String(settings.animations)} minRating=${settings.recommendation.minRating} market=${settings.recommendation.market} variety=${settings.recommendation.variety} ranking=${settings.recommendation.ranking}`,
    );
    log(`settings stored=${kv.getString('settings') ? 'yes' : 'none'}`);
    log(`stores: saved=${saved().length} watched=${watched().length} progress=${progress().length}`);

    log('');
    log('--- filter off ---');
    const movies = await homeList(log, 'movie', settings, false);
    const shows = await homeList(log, 'tv', settings, false);

    log('');
    log('--- filter on ---');
    await homeList(log, 'movie', settings, true);
    await homeList(log, 'tv', settings, true);

    log('');
    log('--- detail, season, external id ---');
    const topMovie = movies[0];
    if (topMovie) {
        const cold = await timed(() => tmdb.detail('movie', topMovie.id));
        log(
            `detail movie ${topMovie.id}: cert=${cold.value.certification ?? 'none'} runtime=${cold.value.runtimeMinutes ?? '?'} genres=${cold.value.genres.length} ${cold.ms} ms (cold)`,
        );
        const warm = await timed(() => tmdb.detail('movie', topMovie.id));
        log(`detail movie ${topMovie.id}: ${warm.ms} ms (warm)`);
        const external = await timed(() => tmdb.externalId('movie', topMovie.id));
        log(`external id: ${external.value ?? 'none'} ${external.ms} ms (cold)`);
    }

    const topShow = shows[0];
    if (topShow) {
        const detail = await timed(() => tmdb.detail('tv', topShow.id));
        log(
            `detail tv ${topShow.id}: cert=${detail.value.certification ?? 'none'} seasons=${detail.value.seasons.length} ${detail.ms} ms (cold)`,
        );
        const season = detail.value.seasons.find((entry) => entry.number > 0) ?? detail.value.seasons[0];
        if (season) {
            const episodes = await timed(() => tmdb.season(topShow.id, season.number));
            log(
                `season tv ${topShow.id} S${season.number}: ${episodes.value.length} episodes ${episodes.ms} ms (cold)`,
            );
        }
    }

    log('');
    log(`stores after: saved=${saved().length} watched=${watched().length} progress=${progress().length}`);
    log('probe done');
}

export default function DataScreen() {
    const settings = useSettings((state) => state.settings);
    const [lines, setLines] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);

    const append = useCallback((line: string) => {
        setLines((previous) => [...previous, line]);
    }, []);

    const run = useCallback(async () => {
        setBusy(true);
        setLines([]);
        try {
            await probe(append);
        } catch (error) {
            append(`probe failed: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            setBusy(false);
        }
    }, [append]);

    useEffect(() => {
        // Deferred one tick so the first paint lands before the probe starts.
        const timer = setTimeout(() => void run(), 0);
        return () => clearTimeout(timer);
    }, [run]);

    const writeSample = useCallback(async () => {
        const now = Date.now();
        const title: Title = {
            id: 550,
            kind: 'movie',
            name: 'Fight Club',
            year: 1999,
            overview: '',
            posterPath: '/p.jpg',
            backdropPath: null,
            rating: 8.4,
            genreIds: [18],
            popularity: 30,
            voteCount: 9000,
            originalLanguage: 'en',
            certification: null,
            releaseDate: '1999-10-15',
        };
        addSaved(title, now);
        markWatched({ id: 550, kind: 'movie', name: 'Fight Club', posterPath: '/p.jpg' }, now);
        saveProgress(
            {
                id: 1399,
                kind: 'tv',
                name: 'Game of Thrones',
                posterPath: '/g.jpg',
                season: 1,
                episode: 2,
                positionMs: 600_000,
                durationMs: 3_000_000,
            },
            now,
        );
        useSettings.getState().update({ autoplay: false });
        await flushAll();
        append(`wrote sample at ${new Date(now).toISOString()}`);
        append(
            `stores: saved=${saved().length} watched=${watched().length} progress=${progress().length} autoplay=${String(useSettings.getState().settings.autoplay)}`,
        );
    }, [append]);

    const corrupt = useCallback(async () => {
        kv.set('progress', '{"version":1,"items":[broken');
        await kv.flush();
        append('progress file corrupted on disk; restart to see it reset');
    }, [append]);

    return (
        <View style={styles.root}>
            <ScrollView contentContainerStyle={styles.content}>
                <Text style={styles.heading}>Swift data probe</Text>
                <Text style={styles.marker}>{DATA_MARKER}</Text>
                {lines.map((line, index) => (
                    <Text key={index} style={styles.line} selectable>
                        {line}
                    </Text>
                ))}
                {busy ? <Text style={styles.line}>…</Text> : null}
            </ScrollView>
            <View style={styles.actions}>
                <Pressable style={styles.button} onPress={() => void run()}>
                    <Text style={styles.label}>Run probe</Text>
                </Pressable>
                <Pressable style={styles.button} onPress={() => void writeSample()}>
                    <Text style={styles.label}>Write sample</Text>
                </Pressable>
                <Pressable style={styles.button} onPress={() => void corrupt()}>
                    <Text style={styles.label}>Corrupt progress</Text>
                </Pressable>
            </View>
            <Text style={styles.hint}>{settings.blockMature ? 'mature filter on' : 'mature filter off'}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: '#0A0A0C' },
    content: { padding: 16, paddingTop: 48, paddingBottom: 140 },
    heading: { color: '#FFFFFF', fontSize: 20, fontWeight: '700', marginBottom: 4 },
    marker: { color: '#5A5A64', fontSize: 10, marginBottom: 12 },
    line: { color: '#D8D8DE', fontSize: 11, lineHeight: 16, fontFamily: 'monospace' },
    actions: { position: 'absolute', left: 12, right: 12, bottom: 40, flexDirection: 'row', gap: 8 },
    button: {
        flex: 1,
        height: 42,
        borderRadius: 21,
        backgroundColor: '#16161B',
        borderColor: '#2C2C33',
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
    hint: { position: 'absolute', bottom: 14, alignSelf: 'center', color: '#5A5A64', fontSize: 10 },
});
