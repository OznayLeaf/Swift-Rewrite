import assert from 'node:assert/strict';
import test from 'node:test';

import {
    assertTarget,
    clearDnsCache,
    hostMatches,
    isPrivateAddress,
} from '../src/security.mjs';

test('hostMatches accepts exact hosts and subdomain patterns only', () => {
    assert.equal(hostMatches('vixsrc.to', ['vixsrc.to']), true);
    assert.equal(hostMatches('VIXSRC.TO', ['vixsrc.to']), true);
    assert.equal(hostMatches('cdn.vixsrc.to', ['vixsrc.to']), false);
    assert.equal(hostMatches('vixsrc.to.evil.com', ['vixsrc.to']), false);
    assert.equal(hostMatches('a.example.com', ['*.example.com']), true);
    assert.equal(hostMatches('a.b.example.com', ['*.example.com']), true);
    assert.equal(hostMatches('example.com', ['*.example.com']), false);
    assert.equal(hostMatches('badexample.com', ['*.example.com']), false);
    assert.equal(hostMatches('', ['*']), false);
});

test('private, loopback, link-local and metadata addresses are recognised', () => {
    for (const address of [
        '127.0.0.1',
        '10.0.0.1',
        '172.16.0.1',
        '192.168.1.1',
        '169.254.169.254',
        '100.64.0.1',
        '0.0.0.0',
        '255.255.255.255',
        '::1',
        '::',
        'fe80::1',
        'fc00::1',
        'fd00:ec2::254',
        '::ffff:192.168.0.1',
    ]) {
        assert.equal(isPrivateAddress(address), true, address);
    }
    for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4001:81b::200e']) {
        assert.equal(isPrivateAddress(address), false, address);
    }
    assert.equal(isPrivateAddress('not-an-ip'), true);
});

test('assertTarget refuses http, credentials, non-standard ports and metadata names', async () => {
    const options = { allowPrivateTargets: true };
    await assert.rejects(assertTarget('http://vixsrc.to/a', options), (error) => error.code === 'target_not_allowed');
    await assert.rejects(assertTarget('https://user:pass@vixsrc.to/a', options), (error) => error.code === 'target_not_allowed');
    await assert.rejects(assertTarget('https://vixsrc.to:8443/a', options), (error) => error.code === 'target_not_allowed');
    await assert.rejects(
        assertTarget('https://169.254.169.254/latest', { allowPrivateTargets: false }),
        (error) => error.code === 'target_not_allowed',
    );
    await assert.rejects(assertTarget('https://metadata.google.internal/x', options), (error) => error.code === 'target_not_allowed');
    await assert.rejects(assertTarget('https://foo.internal/x', options), (error) => error.code === 'target_not_allowed');
    await assert.rejects(assertTarget('not a url', options), (error) => error.code === 'target_not_allowed');
});

test('assertTarget honours the provider host allowlist', async () => {
    const options = { allowPrivateTargets: true, hosts: ['vixsrc.to'] };
    await assert.doesNotReject(assertTarget('https://vixsrc.to/api/movie/550', options));
    await assert.rejects(assertTarget('https://evil.example/api', options), (error) => error.code === 'target_not_allowed');
    await assert.rejects(assertTarget('https://cdn.vixsrc.to/a', options), (error) => error.code === 'target_not_allowed');
});

test('a public hostname that resolves to a private address is refused', async () => {
    clearDnsCache();
    const resolver = async () => [{ address: '10.0.0.5', family: 4 }];
    await assert.rejects(assertTarget('https://looks-public.example/a', { resolver }), (error) => error.code === 'target_not_allowed');
});

test('one private answer among several public ones is still refused', async () => {
    clearDnsCache();
    const resolver = async () => [
        { address: '93.184.216.34', family: 4 },
        { address: 'fd00::1', family: 6 },
    ];
    await assert.rejects(assertTarget('https://mixed.example/a', { resolver }), (error) => error.code === 'target_not_allowed');
});

test('a hostname that cannot resolve fails closed', async () => {
    clearDnsCache();
    const resolver = async () => {
        throw new Error('ENOTFOUND');
    };
    await assert.rejects(assertTarget('https://missing.example/a', { resolver }), (error) => error.code === 'target_not_allowed');
});

test('http can be enabled explicitly for local development', async () => {
    await assert.doesNotReject(
        assertTarget('http://127.0.0.1:80/a', { allowHttp: true, allowPrivateTargets: true }),
    );
    await assert.rejects(
        assertTarget('http://127.0.0.1:8080/a', { allowHttp: true, allowPrivateTargets: true }),
        (error) => error.code === 'target_not_allowed',
    );
});
