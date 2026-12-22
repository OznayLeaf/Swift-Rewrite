/**
 * The reference adapters, registered for the portable core (D17).
 *
 * Each entry is one independent resolver backend lifted from the reference app's
 * vendored TMDB-Embed-API tree and rewritten to run on this runtime. `weight` is
 * the reference app's own ranking weight; it is carried into the source as
 * `reliability` so the ranking that was measured stays comparable.
 *
 * `dead` is filled in only from measurement: an adapter whose site answers 403,
 * 429 or 404, whose token has expired, or whose domain no longer resolves is
 * marked here with that evidence and `core/build.mjs` leaves it out of the bundle
 * — it is not silently retried on every title.
 *
 * Every module here is judged by core/audit.mjs before it is allowed in.
 */

import { get4KHDHubStreams } from './4khdhub.js';
import { getCastletvStreams } from './castletv.js';
import { getDahmermoviesStreams } from './dahmermovies.js';
import { getHdghartvStreams } from './hdghartv.js';
import { getLookmovieStreams } from './lookmovie.js';
import { getOnetouchtvStreams } from './onetouchtv.js';
import { getPrimesrcStreams } from './primesrc.js';
import { getStreamflixStreams } from './streamflix.js';
import { getTwoembedStreams } from './twoembed.js';
import { getVaplayerStreams } from './vaplayer.js';
import { getVideasyStreams } from './videasy.js';
import { getVidgoldStreams } from './vidgold.js';
import { getVidlinkStreams } from './vidlink.js';
import { getVidemStreams } from './videm.js';
import { getVidrockStreams } from './vidrock.js';
import { getVixsrcStreams } from './vixsrc.js';
import { getZxcstreamsStreams } from './zxcstreams.js';

/** id -> reference adapter id. The prefix keeps them apart from CinePro's own. */
export const ADAPTERS = [
    { id: '4khdhub', name: '4KHDHub', weight: 7, fn: get4KHDHubStreams, dead: null },
    { id: 'castletv', name: 'CastleTV', weight: 9, fn: getCastletvStreams, dead: null },
    { id: 'dahmermovies', name: 'DahmerMovies', weight: 6, fn: getDahmermoviesStreams, dead: null },
    {
        id: 'hdghartv',
        name: 'HDGharTV',
        weight: 6,
        fn: getHdghartvStreams,
        dead: 'domain closed: /api/search redirects to https://hdghartv.cc/closed (200, HTML) — no JSON is served any more',
    },
    { id: 'lookmovie', name: 'LookMovie', weight: 6, fn: getLookmovieStreams, dead: null },
    { id: 'onetouchtv', name: 'OneTouchTV', weight: 6, fn: getOnetouchtvStreams, dead: null },
    { id: 'primesrc', name: 'PrimeSrc', weight: 5, fn: getPrimesrcStreams, dead: null },
    { id: 'streamflix', name: 'StreamFlix', weight: 5, fn: getStreamflixStreams, dead: null },
    { id: 'twoembed', name: 'TwoEmbed', weight: 7, fn: getTwoembedStreams, dead: null },
    { id: 'videm', name: 'Videm', weight: 7, fn: getVidemStreams, dead: null },
    { id: 'vidgold', name: 'VidGold', weight: 6, fn: getVidgoldStreams, dead: null },
    { id: 'vidrock', name: 'VidRock', weight: 8, fn: getVidrockStreams, dead: null },
    {
        id: 'vaplayer',
        name: 'VaPlayer',
        weight: 5,
        fn: getVaplayerStreams,
        dead: 'API contract changed: streamdata.vaplayer.ru/api.php answers 200 but data has only [title, imdb_id, file_name, backdrop, cast_urls] — stream_urls, the field this adapter reads, is gone; recovering it would mean reverse-engineering the new API',
    },
    {
        id: 'videasy',
        name: 'Videasy',
        weight: 6,
        fn: getVideasyStreams,
        dead: 'origin down: api.speedracelight.com answers HTTP 522 (Cloudflare, connection to origin timed out) after ~20 s on both /seed and /cdn/sources-with-title',
    },
    { id: 'vidlink', name: 'VidLink', weight: 6, fn: getVidlinkStreams, dead: null },
    { id: 'vixsrc', name: 'VixSrc', weight: 10, fn: getVixsrcStreams, dead: null },
    {
        id: 'zxcstreams',
        name: 'ZXCStreams',
        weight: 5,
        fn: getZxcstreamsStreams,
        dead: 'dead domain: curl could not resolve host for zxcstream.xyz, zxcprime.xyz and r1.zxcstream.xyz (DNS NXDOMAIN)',
    },
];
