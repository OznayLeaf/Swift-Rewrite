import {
    qualityFromUrl,
    dedupeKey,
    audioHints,
    scoreSource,
    parsePlaylist,
    extensionType,
} from '../src/engine/normalize';
import type { StreamSource } from '../src/data/models';

describe('qualityFromUrl', () => {
    it('extracts max height', () => {
        expect(qualityFromUrl('https://x/y/1080p/video.m3u8')).toBe(1080);
        expect(qualityFromUrl('https://x/y/720p/video.mp4')).toBe(720);
    });
    it('returns null when no height', () => {
        expect(qualityFromUrl('https://x/y/video.mp4')).toBeNull();
    });
});

describe('dedupeKey', () => {
    it('strips query for direct urls', () => {
        expect(dedupeKey('https://cdn.example.com/v/abc.m3u8?token=1')).toBe('cdn.example.com/v/abc.m3u8');
    });
});

describe('audioHints', () => {
    it('detects hindi', () => {
        expect(audioHints('https://x/hindi/video.m3u8', ['Hindi'])).toContain('hi');
    });
});

describe('scoreSource', () => {
    it('ranks hls above mp4', () => {
        const hls: StreamSource = {
            url: 'https://x/a.m3u8',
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
        };
        const mp4: StreamSource = { ...hls, url: 'https://x/a.mp4', type: 'mp4' };
        expect(scoreSource(hls)).toBeGreaterThan(scoreSource(mp4));
    });
});

describe('parsePlaylist', () => {
    it('detects master', () => {
        const text = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100,RESOLUTION=1280x720\nseg.m3u8\n';
        const r = parsePlaylist(text);
        expect(r.isMaster).toBe(true);
        expect(r.heights).toContain(720);
    });
});

describe('extensionType', () => {
    it('maps extensions', () => {
        expect(extensionType('https://x/a.m3u8')).toBe('hls');
        expect(extensionType('https://x/a.mp4')).toBe('mp4');
    });
});
