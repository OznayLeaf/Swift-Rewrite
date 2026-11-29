import { getEpisodesPerSeason } from '../core/adapters/lib/cinemeta.js';

/**
 * OneTouchTV needs an absolute episode number for season 2+, which is the sum of
 * the earlier seasons. The endpoint is mocked: what is under test is the shape it
 * returns (per-season maxima, index 0 = season 1) and its behaviour when the API
 * answers with garbage.
 */

const realFetch = globalThis.fetch;

function mockJson(body: unknown, status = 200) {
    globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

afterEach(() => {
    globalThis.fetch = realFetch;
});

describe('getEpisodesPerSeason', () => {
    it('returns the highest episode number per season, in season order', async () => {
        mockJson({
            meta: {
                videos: [
                    { season: 1, number: 10 },
                    { season: 1, number: 3 },
                    { season: 2, number: 7 },
                    { season: 3, number: 1 },
                    { season: 0, number: 99 },
                ],
            },
        });
        await expect(getEpisodesPerSeason('tt-test-1')).resolves.toEqual([10, 7, 1]);
    });

    it('returns an empty list when the payload has no videos', async () => {
        mockJson({ meta: {} });
        await expect(getEpisodesPerSeason('tt-test-2')).resolves.toEqual([]);
    });

    it('returns an empty list on a non-2xx answer instead of throwing', async () => {
        mockJson({}, 500);
        await expect(getEpisodesPerSeason('tt-test-3')).resolves.toEqual([]);
    });

    it('returns an empty list when the request itself fails', async () => {
        globalThis.fetch = jest.fn(async () => {
            throw new Error('offline');
        }) as unknown as typeof fetch;
        await expect(getEpisodesPerSeason('tt-test-4')).resolves.toEqual([]);
    });

    it('caches a result so a second call does not hit the network', async () => {
        mockJson({ meta: { videos: [{ season: 1, number: 6 }] } });
        const first = await getEpisodesPerSeason('tt-test-cache');
        const calls = (globalThis.fetch as jest.Mock).mock.calls.length;
        const second = await getEpisodesPerSeason('tt-test-cache');
        expect(second).toEqual(first);
        expect((globalThis.fetch as jest.Mock).mock.calls.length).toBe(calls);
    });
});
