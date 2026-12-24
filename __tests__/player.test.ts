import type { StreamSource } from '../src/data/models';
import { cueAt, parseVtt } from '../src/player/webvtt';
import {
    RATE_STEPS,
    clampPosition,
    clampVolume,
    formatTime,
    rateLabel,
    isWatched,
    skipBy,
    startPosition,
    stepRate,
    tickIsStale,
    watchedFraction,
} from '../src/player/playback';
import { NO_CODECS } from '../src/player/ranking';
import {
    audioPreferenceScore,
    audioRows,
    captionRows,
    chooseAudio,
    muxedAudioRows,
    nextAudioRank,
    preferredAudioOrder,
    qualityOptions,
    qualityScore,
    rankForPlayer,
    heightQueue,
} from '../src/player/ranking';

let serial = 0;

function source(over: Partial<StreamSource> = {}): StreamSource {
    serial += 1;
    return {
        url: `https://example.test/${serial}.m3u8`,
        quality: '1080p',
        type: 'hls',
        streamable: true,
        audio: ['en'],
        label: '',
        codec: 'avc',
        heights: [1080],
        audioCodecs: [],
        headers: {},
        webPlayable: true,
        provider: 'p',
        ...over,
    };
}

describe('formatTime', () => {
    it('pads only the short form', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(65_000)).toBe('1:05');
        expect(formatTime(3_725_000)).toBe('1:02:05');
    });
});

describe('seeks and skips', () => {
    it('clamps into the duration and opens up when it is unknown', () => {
        expect(clampPosition(-5, 1000)).toBe(0);
        expect(clampPosition(1500, 1000)).toBe(1000);
        expect(clampPosition(1500, 0)).toBe(1500);
    });

    it('skips 10 s inside the ends', () => {
        expect(skipBy(5_000, 10_000, 60_000)).toBe(15_000);
        expect(skipBy(5_000, -10_000, 60_000)).toBe(0);
        expect(skipBy(55_000, 10_000, 60_000)).toBe(60_000);
    });

    it('does not resume inside the end guard', () => {
        expect(startPosition(500_000, 600_000)).toBe(500_000);
        expect(startPosition(599_500, 600_000)).toBe(0);
    });

    it('ignores ticks that still report the old position', () => {
        expect(tickIsStale(120_000, 30_000)).toBe(true);
        expect(tickIsStale(120_000, 119_500)).toBe(false);
        expect(tickIsStale(120_000, 130_000)).toBe(false);
        expect(tickIsStale(null, 30_000)).toBe(false);
    });
});

describe('watched', () => {
    it('counts 90 % and never an unknown duration', () => {
        expect(watchedFraction(50_000, 100_000)).toBe(0.5);
        expect(isWatched(90_000, 100_000)).toBe(true);
        expect(isWatched(89_000, 100_000)).toBe(false);
        expect(isWatched(50_000, 0)).toBe(false);
    });
});

describe('stepRate', () => {
    it('walks the steps and returns to 1x at the ends', () => {
        expect(stepRate(1, 1)).toBe(1.25);
        expect(stepRate(1, -1)).toBe(0.75);
        expect(stepRate(2, 1)).toBe(1);
        expect(stepRate(0.5, -1)).toBe(1);
        expect(stepRate(0.75, -1)).toBe(0.5);
        expect(stepRate(1.5, 1)).toBe(2);
    });

    it('labels each step without trailing zeros', () => {
        expect(RATE_STEPS.map(rateLabel)).toEqual(['0.5x', '0.75x', '1x', '1.25x', '1.5x', '2x']);
    });
});

describe('volume', () => {
    it('clamps to whole percent inside 0 and 1', () => {
        expect(clampVolume(-1)).toBe(0);
        expect(clampVolume(1.4)).toBe(1);
        expect(clampVolume(0.555)).toBe(0.56);
        expect(clampVolume(Number.NaN)).toBe(0);
    });
});

describe('preferredAudioOrder', () => {
    it('starts with the pick, then Settings, then English, then the title language', () => {
        expect(preferredAudioOrder('it', null, 'de')).toEqual(['de', 'en', 'it']);
        expect(preferredAudioOrder('it', 'fr', 'de')).toEqual(['fr', 'de', 'en', 'it']);
        expect(preferredAudioOrder('', null, '')).toEqual(['en']);
    });

    it('normalises three-letter codes and never repeats one', () => {
        expect(preferredAudioOrder('ita', 'it', 'en')).toEqual(['it', 'en']);
    });

    it('keeps English ahead of the title language without dropping it (D52)', () => {
        expect(preferredAudioOrder('ko', null, '')).toEqual(['en', 'ko']);
        expect(preferredAudioOrder('en', null, '')).toEqual(['en']);
        expect(preferredAudioOrder('tr', null, 'it')).toEqual(['it', 'en', 'tr']);
    });
});

describe('audioPreferenceScore', () => {
    it('scores an earlier preference above a later one', () => {
        expect(audioPreferenceScore(source({ audio: ['en'] }), ['en', 'ko'])).toBe(2);
        expect(audioPreferenceScore(source({ audio: ['ko'] }), ['en', 'ko'])).toBe(1);
        expect(audioPreferenceScore(source({ audio: ['hi'] }), ['en', 'ko'])).toBe(0);
        expect(audioPreferenceScore(source({ audio: ['en'] }), [])).toBe(0);
    });

    it('ranks an English file above the title-language file of the same height', () => {
        const korean = source({ audio: ['ko'] });
        const english = source({ audio: ['en'] });
        expect(rankForPlayer([korean, english], preferredAudioOrder('ko', null, ''))[0]).toBe(english);
    });
});

describe('muxedAudioRows', () => {
    it('lists every PMT-verified language of a multi-audio TS source as ts: rows', () => {
        const rows = muxedAudioRows(source({ audio: ['hi', 'ta', 'en'], audioVerified: true }));
        expect(rows.map((r) => r.id)).toEqual(['ts:hi', 'ts:ta', 'ts:en']);
        expect(rows.map((r) => r.language)).toEqual(['hi', 'ta', 'en']);
    });

    it('is empty for unverified claims and single-audio sources', () => {
        expect(muxedAudioRows(source({ audio: ['hi', 'en'] }))).toEqual([]);
        expect(muxedAudioRows(source({ audio: ['en'], audioVerified: true }))).toEqual([]);
        expect(muxedAudioRows(source({ audio: [], audioVerified: true }))).toEqual([]);
    });

    it('a PMT-verified multi-audio source outranks a single-language claim of the same height when it carries the preferred audio', () => {
        const muxed = source({ audio: ['hi', 'en'], audioVerified: true });
        const hindiOnly = source({ audio: ['hi'] });
        expect(rankForPlayer([hindiOnly, muxed], ['en'])[0]).toBe(muxed);
    });
});

describe('nextAudioRank', () => {
    const tamil = source({ audio: ['ta'] });
    const english = source({ audio: ['en'] });
    const silent = source({ audio: [] });

    it('prefers a source that advertises the audio over one that says nothing', () => {
        expect(nextAudioRank([tamil, silent, english], 0, ['en'], new Set())).toBe(2);
    });

    it('falls back to an undeclared source, then gives up', () => {
        expect(nextAudioRank([tamil, english, silent], 0, ['en'], new Set([1]))).toBe(2);
        expect(nextAudioRank([tamil, english], 0, ['en'], new Set([1]))).toBe(-1);
    });

    it('never goes back up the list or repeats a rejected rank', () => {
        expect(nextAudioRank([english, tamil], 1, ['en'], new Set())).toBe(-1);
        expect(nextAudioRank([tamil, tamil], 0, ['en'], new Set([1]))).toBe(-1);
    });

    it('still looks for English when the title language is accepted (D52)', () => {
        expect(nextAudioRank([tamil, english], 0, ['en', 'ta'], new Set())).toBe(1);
        expect(nextAudioRank([tamil, english], 0, ['ta'], new Set())).toBe(-1);
    });
});

describe('rankForPlayer', () => {
    const preferred = ['en'];

    it('puts the better picture first', () => {
        const ranked = rankForPlayer([source({ quality: '720p' }), source({ quality: '2160p' })], preferred);
        expect(ranked.map((entry) => entry.quality)).toEqual(['2160p', '720p']);
    });

    it('prefers the source with the wanted audio, even a smaller picture', () => {
        const italian = source({ audio: ['it'], quality: '2160p', heights: [2160] });
        const english = source({ audio: ['en'], quality: '720p', heights: [720] });
        expect(rankForPlayer([italian, english], preferred)[0]).toBe(english);
    });

    it('starts with the adaptive stream instead of a bigger direct file', () => {
        const direct = source({ quality: '1080p', heights: [1080], type: 'mp4' });
        const adaptive = source({ quality: '720p', heights: [720] });
        expect(rankForPlayer([direct, adaptive], preferred, undefined, { adaptiveFirst: true })[0]).toBe(adaptive);
    });

    it('orders above the phone ceiling as the ceiling, not above it', () => {
        const uhd = source({ quality: '2160p', heights: [2160], type: 'mp4' });
        const hd = source({ quality: '1080p', heights: [1080], type: 'mp4' });
        expect(rankForPlayer([hd, uhd], preferred)[0]).toBe(uhd);
        expect(rankForPlayer([hd, uhd], preferred, undefined, { heightCeiling: 1080 })[0]).toBe(hd);
    });

    it('sinks HEVC and AV1 below H.264 on an equal tuple', () => {
        const hevc = source({ codec: 'hevc' });
        const avc = source({ codec: 'avc' });
        expect(rankForPlayer([hevc, avc], preferred)[0]).toBe(avc);
    });

    it('changes nothing when the device codec list is unknown', () => {
        const hevc = source({ codec: 'hevc' });
        expect(rankForPlayer([hevc], preferred, { video: [], audio: [] })).toEqual([hevc]);
    });

    it('sinks a source whose only video codec the device lacks', () => {
        const hevc = source({ codec: 'hevc', quality: '2160p' });
        const avc = source({ codec: 'avc', quality: '720p' });
        expect(rankForPlayer([hevc, avc], preferred, { video: ['avc'], audio: [] })[0]).toBe(avc);
    });

    it('treats an unlabeled HLS master as just above nothing', () => {
        expect(qualityScore(source({ quality: 'Auto', heights: [] }))).toBe(0.5);
        expect(qualityScore(source({ quality: 'Auto', heights: [1080] }))).toBe(1080);
    });
});

describe('audio menu', () => {
    it('chooses the first language the order names', () => {
        const tracks = [
            { id: '0', language: 'it', label: '' },
            { id: '1', language: 'en', label: '' },
        ];
        expect(chooseAudio(tracks, ['en', 'it'])?.id).toBe('1');
        expect(chooseAudio(tracks, ['de'])?.id).toBe('0');
        expect(chooseAudio([], ['en'])).toBeNull();
    });

    it('matches a named track when the player reports no language', () => {
        // VixSrc's HLS audio groups are named, not coded: a native player can
        // hand back `language: ''` and the label alone has to choose English.
        const tracks = [
            { id: '0', language: '', label: 'Italian' },
            { id: '1', language: '', label: 'English' },
        ];
        expect(chooseAudio(tracks, ['en'])?.id).toBe('1');
    });

    it('labels rows by language, names an unnamed track and numbers duplicates', () => {
        const rows = audioRows([
            { id: '0', language: 'en', label: '' },
            { id: '1', language: 'en', label: '' },
            { id: '2', language: '', label: '' },
        ]);
        expect(rows.map((row) => row.label)).toEqual(['Eng', 'Eng 2', 'Track 3']);
    });
});

describe('caption rows', () => {
    it('starts with Off and keeps one row per language', () => {
        const rows = captionRows([
            { url: 'a', language: '', label: 'English [Forced]' },
            { url: 'b', language: 'eng', label: '' },
            { url: 'c', language: 'de', label: '' },
        ]);
        expect(rows.map((row) => row.label)).toEqual(['Off', 'English', 'German']);
        expect(rows.map((row) => row.id)).toEqual([null, 'a', 'c']);
    });
});

describe('quality options and queue', () => {
    it('starts with Auto and lists each distinct height once, highest first', () => {
        const options = qualityOptions([
            source({ quality: '1080p', heights: [1080] }),
            source({ quality: '1080p', heights: [1080] }),
            source({ quality: '720p', heights: [720] }),
            source({ quality: 'Auto', heights: [2160], qualityVerified: true, type: 'hls' }),
        ]);
        expect(options.map((option) => option.label)).toEqual(['Auto', '2160p', '1080p', '720p']);
        expect(options.map((option) => option.height)).toEqual([null, 2160, 1080, 720]);
    });

    it('queues every server for the picked height before descending', () => {
        const ranked = [
            source({ quality: '720p', heights: [720] }),
            source({ quality: '1080p', heights: [1080], type: 'mp4' }),
            source({ quality: '1080p', heights: [1080], type: 'mp4' }),
            source({ quality: '480p', heights: [480] }),
        ];
        expect(heightQueue(ranked, 1080)).toEqual([1, 2, 0, 3]);
        expect(heightQueue(ranked, 720)).toEqual([0, 3, 1, 2]);
        expect(heightQueue(ranked, null)).toEqual([0, 1, 2, 3]);
    });

    it('includes a verified master that can be capped down to the height', () => {
        const ranked = [
            source({ quality: '720p', heights: [720] }),
            source({ quality: 'Auto', heights: [2160], qualityVerified: true, type: 'hls' }),
        ];
        expect(heightQueue(ranked, 1080)).toEqual([1, 0]);
    });
});

describe('WebVTT', () => {
    const FILE = `WEBVTT

NOTE a comment

1
00:00:01.000 --> 00:00:03.500
Hello <i>there</i>

2
00:01:00.000 --> 00:01:02.000
Second line
keeps both
`;

    it('parses the cues and strips markup', () => {
        const cues = parseVtt(FILE);
        expect(cues).toHaveLength(2);
        expect(cues[0]).toEqual({ startMs: 1_000, endMs: 3_500, text: 'Hello there' });
        expect(cues[1]?.text).toBe('Second line\nkeeps both');
    });

    it('finds the cue at a position and stops at its end', () => {
        const cues = parseVtt(FILE);
        expect(cueAt(cues, 2_000)).toBe('Hello there');
        expect(cueAt(cues, 3_600)).toBeNull();
        expect(cueAt(cues, 60_500)).toBe('Second line\nkeeps both');
    });

    it('ignores a block without timing', () => {
        expect(parseVtt('WEBVTT\n\njust text\n')).toEqual([]);
    });
});

describe('verified sources outrank labels', () => {
    it('uses the manifest height, not the claim, once a source is checked', () => {
        expect(qualityScore(source({ quality: '2160p', heights: [1080], qualityVerified: true }))).toBe(1080);
        expect(qualityScore(source({ quality: '2160p', heights: [] }))).toBe(2160);
    });

    it('ranks a checked 720p above an unchecked 2160p claim', () => {
        const checked = source({ quality: '720p', heights: [720], qualityVerified: true });
        const claim = source({ quality: '2160p', heights: [2160] });
        const ranked = rankForPlayer([claim, checked], ['en'], NO_CODECS, { adaptiveFirst: true });
        expect(ranked[0]?.url).toBe(checked.url);
    });

    it('keeps a checked taller source ahead of a checked shorter one', () => {
        const tall = source({ quality: '1080p', heights: [1080], qualityVerified: true });
        const short = source({ quality: '480p', heights: [480], qualityVerified: true });
        const ranked = rankForPlayer([short, tall], ['en'], NO_CODECS, { adaptiveFirst: true });
        expect(ranked[0]?.url).toBe(tall.url);
    });
});
