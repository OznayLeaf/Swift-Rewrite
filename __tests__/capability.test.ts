import type { StreamSource } from '../src/data/models';

jest.mock('../core/providers.allowlist.json', () => ({
    android: ['a-ok'],
    web: ['w-ok'],
    providers: [
        { id: 'w-ok', android: 'ok', web: 'ok' },
        { id: 'w-partial', android: 'partial', web: 'partial' },
        { id: 'a-partial', android: 'partial', web: 'blocked' },
        { id: 'ref-twoembed', android: 'partial', web: 'blocked' },
        { id: 'ref-videm', android: 'partial', web: 'blocked' },
        { id: 'ref-vixsrc', android: 'ok', web: 'partial' },
        { id: 'dead', android: 'dead', web: 'dead' },
    ],
}));

jest.mock('../src/player/web-adapters.generated', () => ({
    WEB_PLAYABLE_ADAPTERS: ['w-ok'],
    isAdapterWebPlayable: (id: string) => id === 'w-ok',
}));

import { allowedProviderIds, computeWebPlayable, isSuitable } from '../src/engine/capability';

const source = (over: Partial<StreamSource> = {}): StreamSource => ({
    url: 'https://cdn.example.com/v/1080p/master.m3u8',
    quality: '1080p',
    type: 'hls',
    streamable: true,
    audio: [],
    label: '',
    codec: '',
    heights: [1080],
    audioCodecs: [],
    headers: {},
    webPlayable: true,
    provider: 'p',
    ...over,
});

describe('allowedProviderIds', () => {
    it('offers web only the measured browser adapters, never a partial one', () => {
        // `w-partial` resolved and verified sources on Node but its discovery
        // request is CORS-blocked in a browser (D24), so trying it only costs a
        // timeout. This was the bug: `partial` used to pass on web too.
        expect(allowedProviderIds('web')).toEqual(['w-ok']);
    });

    it('keeps partial providers on Android, where they can still play', () => {
        expect(allowedProviderIds('android')).toEqual([
            'w-ok',
            'w-partial',
            'a-partial',
            'ref-twoembed',
            'ref-videm',
            'ref-vixsrc',
        ]);
    });

    it('never offers the buzz/vixsrc adapters on web (direct discovery is CORS-blocked)', () => {
        // Their endpoints send no CORS headers, so in a browser they can
        // only cost a timeout; the web gate simply excludes them.
        expect(allowedProviderIds('web')).toEqual(['w-ok']);
        expect(allowedProviderIds('android')).toContain('ref-twoembed');
        expect(allowedProviderIds('android')).toContain('ref-vixsrc');
    });
});

describe('computeWebPlayable', () => {
    it('accepts an https HLS or MP4 source with no forbidden headers', () => {
        expect(computeWebPlayable(source(), {})).toBe(true);
        expect(computeWebPlayable(source({ url: 'https://cdn.example.com/film.mp4', type: 'mp4' }), {})).toBe(true);
    });

    it('rejects a source that needs a browser-forbidden header', () => {
        expect(computeWebPlayable(source(), { Referer: 'https://site.example/' })).toBe(false);
        expect(computeWebPlayable(source(), { origin: 'https://site.example' })).toBe(false);
        expect(computeWebPlayable(source(), { Cookie: 'a=b' })).toBe(false);
    });

    it('accepts http only to loopback/private hosts (local dev servers), rejects public http', () => {
        expect(computeWebPlayable(source({ url: 'http://192.168.110.213:8798/media?u=x' }), {})).toBe(true);
        expect(computeWebPlayable(source({ url: 'http://127.0.0.1:8798/media?u=x' }), {})).toBe(true);
        expect(computeWebPlayable(source({ url: 'http://cdn.example.com/master.m3u8' }), {})).toBe(false);
    });

    it('rejects http, DASH/MKV and unknown types', () => {
        expect(computeWebPlayable(source({ url: 'http://cdn.example.com/master.m3u8' }), {})).toBe(false);
        expect(computeWebPlayable(source({ type: 'dash' }), {})).toBe(false);
        expect(computeWebPlayable(source({ type: 'mkv' }), {})).toBe(false);
    });
});

describe('isSuitable', () => {
    it('applies the web format and header gate, but not on Android', () => {
        const needsHeaders = source({ webPlayable: false });
        expect(isSuitable(needsHeaders, 'web')).toBe(false);
        expect(isSuitable(needsHeaders, 'android')).toBe(true);
    });

    it('drops a source the provider marked unstreamable', () => {
        expect(isSuitable(source({ streamable: false }), 'android')).toBe(false);
    });
});
