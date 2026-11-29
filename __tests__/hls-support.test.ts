import { decideHlsEngine, isSafariUserAgent } from '../src/player/hls-support';

const CHROME_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const SAFARI_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0';
const EDGE_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0';

describe('decideHlsEngine', () => {
    it('chooses native for a Safari "maybe"', () => {
        expect(decideHlsEngine('maybe', SAFARI_UA, true)).toBe('native');
    });

    it('chooses hls.js for Chromium, which answers "maybe" and cannot play HLS', () => {
        // Measured in NOTES 4.8: Chromium's canPlayType is not a player.
        expect(decideHlsEngine('maybe', CHROME_UA, true)).toBe('hlsjs');
        expect(decideHlsEngine('maybe', EDGE_UA, true)).toBe('hlsjs');
    });

    it('chooses hls.js when MediaSource exists and nothing is native', () => {
        expect(decideHlsEngine('', FIREFOX_UA, true)).toBe('hlsjs');
    });

    it('reports none when there is neither native support nor MediaSource', () => {
        expect(decideHlsEngine('', FIREFOX_UA, false)).toBe('none');
        expect(decideHlsEngine('maybe', CHROME_UA, false)).toBe('none');
    });

    it('trusts a "probably" without asking who the browser is', () => {
        expect(decideHlsEngine('probably', FIREFOX_UA, false)).toBe('native');
    });
});

describe('isSafariUserAgent', () => {
    it('recognises Safari and rejects the browsers that pretend to be it', () => {
        expect(isSafariUserAgent(SAFARI_UA)).toBe(true);
        expect(isSafariUserAgent(CHROME_UA)).toBe(false);
        expect(isSafariUserAgent(EDGE_UA)).toBe(false);
        expect(isSafariUserAgent(FIREFOX_UA)).toBe(false);
    });
});
