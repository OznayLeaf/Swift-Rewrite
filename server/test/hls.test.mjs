import assert from 'node:assert/strict';
import test from 'node:test';

import {
    looksLikePlaylistBody,
    looksLikePlaylistContentType,
    looksLikePlaylistPath,
    rewritePlaylist,
} from '../src/hls.mjs';

const base = 'https://cdn.example/path/master.m3u8?token=1';
const build = (url) => `https://gateway.test/media?t=${Buffer.from(url).toString('base64url')}`;

test('playlist detection covers body, type and path', () => {
    assert.equal(looksLikePlaylistBody('#EXTM3U\n#EXT-X-VERSION:3'), true);
    assert.equal(looksLikePlaylistBody('\uFEFF#EXTM3U'), true);
    assert.equal(looksLikePlaylistBody('<!doctype html>'), false);
    assert.equal(looksLikePlaylistContentType('application/vnd.apple.mpegurl'), true);
    assert.equal(looksLikePlaylistContentType('application/x-mpegURL; charset=utf-8'), true);
    assert.equal(looksLikePlaylistContentType('video/mp4'), false);
    assert.equal(looksLikePlaylistPath('/a/b/index.m3u8'), true);
    assert.equal(looksLikePlaylistPath('/a/b/index.M3U8'), true);
    assert.equal(looksLikePlaylistPath('/a/b/segment.ts'), false);
});

test('a master playlist rewrites variants, audio, keys and maps', () => {
    const source = [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",URI="audio/en.m3u8"',
        '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720,AUDIO="a"',
        'v720/index.m3u8',
        '#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=1920x1080',
        'https://cdn.example/abs/1080.m3u8?x=1',
    ].join('\n');
    const result = rewritePlaylist(source, base, build);
    assert.equal(result.rewritten, 3);
    assert.equal(result.skipped, 0);
    assert.ok(result.text.includes(build('https://cdn.example/path/audio/en.m3u8')));
    assert.ok(result.text.includes(build('https://cdn.example/path/v720/index.m3u8')));
    assert.ok(result.text.includes(build('https://cdn.example/abs/1080.m3u8?x=1')));
    assert.ok(!result.text.includes('URI="audio/en.m3u8"'));
    assert.ok(result.text.startsWith('#EXTM3U'));
});

test('media playlists rewrite segments, keys and init maps', () => {
    const source = [
        '#EXTM3U',
        '#EXT-X-VERSION:6',
        '#EXT-X-TARGETDURATION:6',
        '#EXT-X-KEY:METHOD=AES-128,URI="../keys/k1.bin",IV=0x00',
        '#EXT-X-MAP:URI="init.mp4"',
        '#EXTINF:6.0,',
        'seg-1.m4s',
        '#EXTINF:6.0,',
        '/root/seg-2.m4s',
        '#EXT-X-ENDLIST',
    ].join('\r\n');
    const result = rewritePlaylist(source, base, build);
    assert.equal(result.rewritten, 4);
    assert.ok(result.text.includes(build('https://cdn.example/keys/k1.bin')));
    assert.ok(result.text.includes('URI="' + build('https://cdn.example/path/init.mp4') + '"'));
    assert.ok(result.text.includes(build('https://cdn.example/path/seg-1.m4s')));
    assert.ok(result.text.includes(build('https://cdn.example/root/seg-2.m4s')));
    // CRLF is preserved.
    assert.ok(result.text.includes('\r\n'));
    assert.ok(result.text.includes('#EXT-X-ENDLIST'));
});

test('data URIs and playlist variables are left alone', () => {
    const source = [
        '#EXTM3U',
        '#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain;base64,AAAA"',
        '#EXT-X-STREAM-INF:BANDWIDTH=1',
        '{$var}/index.m3u8',
    ].join('\n');
    const result = rewritePlaylist(source, base, build);
    assert.equal(result.rewritten, 0);
    assert.equal(result.skipped, 2);
    assert.ok(result.text.includes('data:text/plain;base64,AAAA'));
    assert.ok(result.text.includes('{$var}/index.m3u8'));
});

test('a build failure stops the rewrite instead of leaking a direct URL', () => {
    const source = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://evil.example/x.m3u8';
    assert.throws(() =>
        rewritePlaylist(source, base, () => {
            throw new Error('host not allowed');
        }),
    );
});

test('an empty or comment-only playlist is returned unchanged', () => {
    const result = rewritePlaylist('#EXTM3U\n#EXT-X-ENDLIST\n', base, build);
    assert.equal(result.rewritten, 0);
    assert.equal(result.text, '#EXTM3U\n#EXT-X-ENDLIST\n');
});
