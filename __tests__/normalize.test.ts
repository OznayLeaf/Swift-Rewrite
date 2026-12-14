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
    it('ignores signing and tracking parameters', () => {
        expect(dedupeKey('https://cdn.example.com/v/abc.m3u8?token=1&utm_source=x')).toBe(
            'cdn.example.com/v/abc.m3u8',
        );
        expect(dedupeKey('https://cdn.example.com/v/abc.m3u8?X-Amz-Signature=abc&X-Amz-Expires=60')).toBe(
            'cdn.example.com/v/abc.m3u8',
        );
    });

    it('keeps content selectors, so two audio tracks do not merge', () => {
        expect(dedupeKey('https://cdn.example.com/v/abc.m3u8?audio=eng')).toBe(
            'cdn.example.com/v/abc.m3u8?audio=eng',
        );
        expect(dedupeKey('https://cdn.example.com/v/abc.m3u8?audio=eng')).not.toBe(
            dedupeKey('https://cdn.example.com/v/abc.m3u8?audio=hin'),
        );
        expect(dedupeKey('https://cdn.example.com/v/abc.m3u8?b=2&a=1')).toBe(
            dedupeKey('https://cdn.example.com/v/abc.m3u8?a=1&b=2'),
        );
    });
});

describe('audioHints', () => {
    it('detects hindi', () => {
        expect(audioHints('https://x/hindi/video.m3u8', ['Hindi'])).toContain('hi');
    });
    it('detects a label that is the whole text', () => {
        // CastleTV sends `English` alone; the old regex needed punctuation
        // around the word, so this returned nothing.
        expect(audioHints('https://img1.hscow.com/x.m3u8', ['English'])).toEqual(['en']);
        expect(audioHints('https://img1.hscow.com/x.m3u8', ['Kannada'])).toEqual(['kn']);
    });
    it('detects the three-letter codes a master playlist sends', () => {
        expect(audioHints('https://x/master', ['ita', 'eng', '720p'])).toEqual(['it', 'en']);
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
