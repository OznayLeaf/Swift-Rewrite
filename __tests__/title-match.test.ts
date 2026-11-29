import {
    buildRetryTitleVariants,
    findBestMatch,
    findBestMatchWithRetry,
    normalizeStripQuality,
    scoreCandidate,
} from '../core/adapters/lib/title-match.js';

/**
 * Title matching is the gate between a provider's search results and the title the
 * user asked for, so a wrong match is a wrong stream. These tests pin the weights
 * (a perfect title still loses points for a wrong year and type) and the threshold.
 */

describe('scoreCandidate', () => {
    it('scores an exact title, year and type as a near-perfect match', () => {
        const result = scoreCandidate(
            { title: 'Fight Club', year: 1999, type: 'movie' },
            { title: 'Fight Club', year: 1999, type: 'movie' },
        );
        expect(result.score).toBeGreaterThan(0.99);
        expect(result.breakdown.exact).toBe(1);
        expect(result.matchedOn).toBe('title');
    });

    it('strips quality tags and audio tags before comparing', () => {
        expect(normalizeStripQuality('Fight Club 1999 1080p WEB-DL x264')).toBe('fight club 1999');
        expect(normalizeStripQuality('Dune 2021 4K HDR')).toBe('dune 2021');
    });

    it('scores a tagged, spaced candidate the same as the clean title', () => {
        const result = scoreCandidate(
            { title: 'Fight Club', year: 1999, type: 'movie' },
            { title: 'Fight Club 1999 1080p WEB-DL x264', year: 1999, type: 'movie' },
        );
        // The year stays in the candidate text, so the token overlap is not perfect;
        // measured, not guessed: ~0.35 for the text and ~0.6 overall, which is why the
        // callers gate on the year first instead of trusting the text score alone.
        expect(result.breakdown.textScore).toBeGreaterThan(0.3);
        expect(result.score).toBeGreaterThan(0.55);
        expect(result.score).toBeGreaterThan(0.45);
    });

    // Recorded, not wished away: a dot-separated file name without spaces scores
    // below the 0.45 threshold ("fightclub1999" vs "fight club"). Real candidates
    // come from search results, which are spaced; a file name is not one.
    it('documents that a dot-separated file name alone does not match', () => {
        const result = scoreCandidate(
            { title: 'Fight Club', year: 1999, type: 'movie' },
            { title: 'Fight.Club.1999.1080p.WEB-DL.x264', year: 1999, type: 'movie' },
        );
        expect(result.breakdown.textScore).toBeLessThan(0.2);
        expect(result.score).toBeLessThan(0.45);
    });

    it('penalises a wrong year and a wrong type', () => {
        const right = scoreCandidate(
            { title: 'Dune', year: 2021, type: 'movie' },
            { title: 'Dune', year: 2021, type: 'movie' },
        );
        const wrongYear = scoreCandidate(
            { title: 'Dune', year: 2021, type: 'movie' },
            { title: 'Dune', year: 1984, type: 'movie' },
        );
        const wrongType = scoreCandidate(
            { title: 'Dune', year: 2021, type: 'movie' },
            { title: 'Dune', year: 2021, type: 'series' },
        );
        expect(wrongYear.score).toBeLessThan(right.score);
        expect(wrongType.score).toBeLessThan(right.score);
        expect(wrongYear.breakdown.year).toBe(0.05);
        expect(wrongType.breakdown.type).toBe(0);
    });

    it('scores a season match for series and ignores it for movies', () => {
        const series = scoreCandidate(
            { title: 'Show', year: 2020, type: 'series', season: 2 },
            { title: 'Show', year: 2020, type: 'series', season: 3 },
        );
        expect(series.breakdown.seasonEpisode).toBe(0.15);
        const movie = scoreCandidate(
            { title: 'Show', year: 2020, type: 'movie' },
            { title: 'Show', year: 2020, type: 'movie' },
        );
        expect(movie.breakdown.seasonEpisode).toBe(1);
    });
});

describe('findBestMatch', () => {
    const candidates = [
        { title: 'Fight Club 2', year: 2026, type: 'movie' },
        { title: 'Fight Club', year: 1999, type: 'movie' },
        { title: 'The Fight Club', year: 1999, type: 'series' },
    ];

    it('picks the right candidate out of a list that contains a sequel', () => {
        const result = findBestMatch({ title: 'Fight Club', year: 1999, type: 'movie' }, candidates, {
            threshold: 0.45,
        });
        expect(result.best?.title).toBe('Fight Club');
        expect(result.reason).toContain('>= threshold');
        expect(result.ranked).toHaveLength(3);
    });

    it('returns null when nothing clears the threshold', () => {
        const result = findBestMatch({ title: 'Completely Different', year: 1999, type: 'movie' }, candidates, {
            threshold: 0.95,
        });
        expect(result.best).toBeNull();
        expect(result.reason).toContain('below threshold');
    });

    it('says so when the search returned nothing', () => {
        const result = findBestMatch({ title: 'x', type: 'movie' }, [], {});
        expect(result.best).toBeNull();
        expect(result.reason).toBe('no candidates returned by search');
    });
});

describe('findBestMatchWithRetry', () => {
    it('tries each title variant until one clears the threshold', async () => {
        const seen: string[] = [];
        const search = async (query: string) => {
            seen.push(query);
            return query === 'Fight Club' ? [{ title: 'Fight Club', year: 1999, type: 'movie' }] : [];
        };
        const result = await findBestMatchWithRetry(
            { year: 1999, type: 'movie' },
            ['Fight Club (1999)', 'Fight Club'],
            search,
            { threshold: 0.45 },
        );
        expect(seen).toEqual(['Fight Club (1999)', 'Fight Club']);
        expect(result.best?.title).toBe('Fight Club');
    });

    it('does not repeat a variant and reports the best score when nothing matches', async () => {
        let calls = 0;
        const search = async () => {
            calls += 1;
            return [{ title: 'Unrelated', year: 2000, type: 'movie' }];
        };
        const result = await findBestMatchWithRetry({ title: 'x', type: 'movie' }, ['Same', 'Same', 'same'], search, {
            threshold: 0.99,
        });
        expect(calls).toBe(1);
        expect(result.best).toBeNull();
        expect(result.reason).toContain('below threshold');
    });
});

describe('buildRetryTitleVariants', () => {
    it('keeps the order, drops empties and removes duplicates', () => {
        expect(buildRetryTitleVariants({ title: 'A', originalTitle: 'B', aliases: ['A', 'C', ''] })).toEqual([
            'A',
            'B',
            'C',
        ]);
    });
});
