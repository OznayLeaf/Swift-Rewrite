import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Video, { type OnVideoErrorData } from 'react-native-video';

/**
 * Dev-only header-chain proof (NOTES §4.9, area 3).
 *
 * Plays a stream served by `node scripts/header-chain.mjs` whose every request
 * demands `Referer` and `X-Swift-Token`. The server logs what arrived; this screen
 * only reports whether a frame appeared, because the interesting evidence is the
 * server's request table, not a green tick here.
 *
 * `10.0.2.2` is the host loopback as seen from the Android emulator.
 */
const CHAIN_URL = process.env.EXPO_PUBLIC_CHAIN_URL ?? 'http://10.0.2.2:8799/redirect.m3u8';

const HEADERS = {
    Referer: 'https://swift.example/',
    'X-Swift-Token': 'chain-test',
    'User-Agent': 'swift-header-chain/1.0',
};

const BG = '#0A0A0C';
const MUTED = '#9C9CA6';

export default function HeaderChainScreen() {
    const [state, setState] = useState('starting');
    const [detail, setDetail] = useState('');
    const rendered = useRef(false);

    useEffect(() => {
        const timer = setTimeout(() => {
            if (!rendered.current) {
                setState('no first frame');
                console.log('[header-chain] firstFrame=false after 20 s');
            }
        }, 20000);
        return () => clearTimeout(timer);
    }, []);

    const finish = useCallback((message: string) => {
        console.log('[header-chain]', message);
        setDetail(message);
    }, []);

    return (
        <View style={styles.root}>
            <Video
                source={{ uri: CHAIN_URL, headers: HEADERS, type: 'm3u8' }}
                style={styles.video}
                resizeMode="contain"
                muted
                onLoad={(data) => {
                    setState(`loaded ${data.duration?.toFixed(1) ?? '?'} s`);
                    console.log('[header-chain] onLoad duration=' + data.duration);
                }}
                onProgress={(data) => {
                    if (rendered.current || data.currentTime <= 0) return;
                    rendered.current = true;
                    setState('first frame');
                    finish(`firstFrame=true currentTime=${data.currentTime.toFixed(2)}`);
                }}
                onError={(error: OnVideoErrorData) => {
                    const message =
                        `${error.error?.errorString ?? 'error'} ${error.error?.errorException ?? ''}`.trim();
                    setState('error');
                    finish(`firstFrame=false ${message}`);
                }}
            />
            <View style={styles.overlay} pointerEvents="none">
                <Text style={styles.headline}>Swift · header chain</Text>
                <Text style={styles.line}>{CHAIN_URL}</Text>
                <Text style={styles.line}>{state}</Text>
                <Text style={styles.mono}>{Object.keys(HEADERS).join(' + ')}</Text>
                {detail !== '' && <Text style={styles.mono}>{detail}</Text>}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: BG },
    video: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000' },
    overlay: { gap: 4, paddingTop: 64 },
    headline: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', paddingHorizontal: 16 },
    line: { color: MUTED, fontSize: 13, paddingHorizontal: 16 },
    mono: { color: MUTED, fontSize: 11, fontFamily: 'monospace', paddingHorizontal: 16 },
});
