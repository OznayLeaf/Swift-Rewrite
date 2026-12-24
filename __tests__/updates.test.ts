import { updateRowIsActionable, updateRowLabel, type UpdatesState } from '../src/updates/store';
import { compareVersions, isNewerBuild, parseVersionCodeFooter, parseVersionTag } from '../src/updates/versions';

describe('compareVersions', () => {
    it('orders dotted numeric versions', () => {
        expect(compareVersions('1.0.1', '1.0.0')).toBe(1);
        expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
        expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
        expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
        expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
    });

    it('treats missing parts as zero and strips a leading v', () => {
        expect(compareVersions('1.1', '1.1.0')).toBe(0);
        expect(compareVersions('v1.2.0', '1.2.0')).toBe(0);
        expect(compareVersions('1.2', '1.2.1')).toBe(-1);
    });
});

describe('parseVersionTag', () => {
    it('accepts release tags and rejects junk', () => {
        expect(parseVersionTag('v1.4.0')).toBe('1.4.0');
        expect(parseVersionTag('1.4.0')).toBe('1.4.0');
        expect(parseVersionTag('release-1')).toBeNull();
        expect(parseVersionTag('')).toBeNull();
    });
});

describe('isNewerBuild', () => {
    it('offers only a strictly newer marketing version', () => {
        expect(isNewerBuild('1.0.4', '1.0.3', 'versionCode: 5', '4')).toBe(true);
        expect(isNewerBuild('1.0.3', '1.0.3', 'versionCode: 4', '4')).toBe(false);
        expect(isNewerBuild('1.0.2', '1.0.3', 'versionCode: 9', '4')).toBe(false);
    });

    it('never offers when the current version is unreadable', () => {
        expect(isNewerBuild('1.0.4', null, 'versionCode: 5', '4')).toBe(false);
    });

    it('uses the footer code only for equal versions with a plain-integer build', () => {
        expect(isNewerBuild('1.0.3', '1.0.3', 'notes\nversionCode: 5', '4')).toBe(true);
        // A versionName-shaped build string must not parse down to 1 and false-fire.
        expect(isNewerBuild('1.0.3', '1.0.3', 'versionCode: 4', '1.0.3')).toBe(false);
        expect(isNewerBuild('1.0.3', '1.0.3', 'no footer', '4')).toBe(false);
        expect(isNewerBuild('1.0.3', '1.0.3', 'versionCode: 4', null)).toBe(false);
    });
});

describe('parseVersionCodeFooter', () => {
    it('reads the versionCode footer from release notes', () => {
        expect(parseVersionCodeFooter('Bug fixes.\nversionCode: 12')).toBe(12);
        expect(parseVersionCodeFooter('no footer here')).toBeNull();
    });
});

describe('update row label', () => {
    const base: Pick<UpdatesState, 'otaPhase' | 'apkPhase' | 'apkVersion' | 'apkProgress' | 'swWaiting'> = {
        otaPhase: 'idle',
        apkPhase: 'idle',
        apkVersion: null,
        apkProgress: 0,
        swWaiting: false,
    };

    it('shows the installed version when nothing is pending', () => {
        expect(updateRowLabel(base, '1.0.0')).toBe('Version 1.0.0');
        expect(updateRowLabel({ ...base, otaPhase: 'upToDate', apkPhase: 'upToDate' }, '1.0.0')).toBe('Version 1.0.0');
    });

    it('prioritises apply actions over versions', () => {
        expect(updateRowLabel({ ...base, swWaiting: true }, '1.0.0')).toBe('Update ready');
        expect(updateRowLabel({ ...base, otaPhase: 'ready' }, '1.0.0')).toBe('Restart to apply');
        expect(updateRowLabel({ ...base, apkPhase: 'available', apkVersion: '1.0.1' }, '1.0.0')).toBe(
            'New version 1.0.1',
        );
    });

    it('reports progress and retry states', () => {
        expect(updateRowLabel({ ...base, apkPhase: 'downloading', apkProgress: 0.42 }, '1.0.0')).toBe(
            'Downloading 42%',
        );
        expect(updateRowLabel({ ...base, apkPhase: 'installing' }, '1.0.0')).toBe('Opening installer…');
        expect(updateRowLabel({ ...base, otaPhase: 'checking' }, '1.0.0')).toBe('Checking…');
        expect(updateRowLabel({ ...base, otaPhase: 'error' }, '1.0.0')).toBe('Tap to retry');
    });

    it('is actionable only when a tap applies something', () => {
        expect(updateRowIsActionable(base)).toBe(false);
        expect(updateRowIsActionable({ ...base, swWaiting: true })).toBe(true);
        expect(updateRowIsActionable({ ...base, otaPhase: 'ready' })).toBe(true);
        expect(updateRowIsActionable({ ...base, apkPhase: 'available' })).toBe(true);
        expect(updateRowIsActionable({ ...base, apkPhase: 'downloading' })).toBe(false);
    });
});
