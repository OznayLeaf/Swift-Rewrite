/**
 * TwoEmbed — its current backend is the buzz engine on vidsrc.buzz (the
 * 2embed.cc/to shells only iframe into it). See lib/buzz.js for the flow.
 */

import { makeBuzzFetcher } from './lib/buzz.js';

const fetchBuzz = makeBuzzFetcher({
    embedHosts: ['vidsrc.buzz'],
    apiPath: '/pl/api.php',
    streamHost: 'vidsrc.buzz',
});

export async function getTwoembedStreams(media) {
    return fetchBuzz(media);
}
