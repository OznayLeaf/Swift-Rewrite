/**
 * Videm — the same buzz engine as TwoEmbed, on videm.cc (its embed pages
 * are also mirrored on videm.buzz). See lib/buzz.js for the flow.
 */

import { makeBuzzFetcher } from './lib/buzz.js';

const fetchBuzz = makeBuzzFetcher({
    embedHosts: ['videm.cc', 'videm.buzz'],
    apiPath: '/api.php',
    streamHost: 'videm.cc',
});

export async function getVidemStreams(media) {
    return fetchBuzz(media);
}
