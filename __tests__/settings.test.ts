import { Platform } from 'react-native';

import { LANGUAGES, codeForName, displayName, normalize, shortName, stripQualifier } from '../src/settings/languages';
import {
    AUDIO_OPTIONS,
    QUALITY_LABELS,
    applied,
    pickerHint,
    pickerIndex,
    pickerOptions,
    pickerTitle,
    restoredRecommendation,
    rowValue,
    type PickerKind,
} from '../src/settings/settingsData';
import { DEFAULT_SETTINGS, QUALITIES, decodeSettings, useSettings } from '../src/storage/settings';
import { useMotionStore } from '../src/theme/useMotion';

describe('languages', () => {
    it('offers the 72 picker languages with English and Italian first', () => {
        expect(LANGUAGES).toHaveLength(72);
        expect(LANGUAGES[0]).toEqual({ code: 'en', name: 'English' });
        expect(LANGUAGES[1]).toEqual({ code: 'it', name: 'Italian' });
        const names = LANGUAGES.slice(2).map((language) => language.name);
        expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    });

    it('normalises every three-letter code the list carries', () => {
        expect(normalize('ita')).toBe('it');
        expect(normalize('eng')).toBe('en');
        expect(normalize('deu')).toBe('de');
        expect(normalize('ger')).toBe('de');
        expect(normalize('zho')).toBe('zh');
        expect(normalize('chi')).toBe('zh');
        expect(normalize('sqi')).toBe('sq');
        expect(normalize('alb')).toBe('sq');
        expect(normalize('mkd')).toBe('mk');
        expect(normalize('ron')).toBe('ro');
        expect(normalize('slk')).toBe('sk');
        expect(normalize('cym')).toBe('cy');
    });

    it('takes the language out of a region tag and lowercases it', () => {
        expect(normalize('ita-IT')).toBe('it');
        expect(normalize(' EN_us ')).toBe('en');
        expect(normalize('pt-BR')).toBe('pt');
    });

    it('keeps a code it has never heard of instead of dropping the track', () => {
        expect(normalize('xyz')).toBe('xyz');
        expect(displayName('xyz')).toBe('XYZ');
        expect(normalize('')).toBeNull();
        expect(normalize('   ')).toBeNull();
    });

    it('names the codes the pickers carry', () => {
        expect(displayName('it')).toBe('Italian');
        expect(displayName('fil')).toBe('Filipino');
    });

    it('reads the code behind a track label, qualifiers stripped', () => {
        expect(codeForName('English')).toBe('en');
        expect(codeForName('Italian [Forced]')).toBe('it');
        expect(codeForName('English (SDH)')).toBe('en');
        expect(codeForName('Deutsch')).toBe('de');
        expect(codeForName('greek')).toBe('el');
        expect(codeForName('Klingon')).toBeNull();
    });

    it('strips only a bracketed qualifier at the end', () => {
        expect(stripQualifier('Italian [Forced]')).toBe('Italian');
        expect(stripQualifier('English (SDH)')).toBe('English');
        expect(stripQualifier('Italian (Italy) [Forced]')).toBe('Italian (Italy)');
        expect(stripQualifier('Italian (not closed')).toBe('Italian (not closed');
    });

    it('shortens a name to three letters for a menu pill', () => {
        expect(shortName('en')).toBe('Eng');
        expect(shortName('hi')).toBe('Hin');
        expect(shortName('')).toBe('');
    });
});

describe('settings pickers', () => {
    it('lists the options each picker offers', () => {
        expect(pickerOptions('quality')).toHaveLength(8);
        expect(pickerOptions('rating')).toHaveLength(4);
        expect(pickerOptions('market')).toHaveLength(4);
        expect(pickerOptions('ranking')).toHaveLength(3);
        expect(pickerOptions('variety')).toHaveLength(3);
        expect(pickerOptions('audio')).toHaveLength(73);
        expect(pickerOptions('captions')).toHaveLength(73);
        expect(AUDIO_OPTIONS[0]).toEqual({ value: '', label: 'Auto' });
        expect(pickerOptions('captions')[0]).toEqual({ value: '', label: 'Off' });
    });

    it('prints the shipped values on an untouched install', () => {
        expect(rowValue(DEFAULT_SETTINGS, 'audio')).toBe('Auto');
        expect(rowValue(DEFAULT_SETTINGS, 'captions')).toBe('Off');
        // Native defaults to a 1080p cap (2026-12-23); the web stays Auto.
        expect(rowValue(DEFAULT_SETTINGS, 'quality')).toBe(Platform.OS !== 'web' ? '1080p' : 'Auto');
        expect(rowValue(DEFAULT_SETTINGS, 'rating')).toBe('7.0+');
        expect(rowValue(DEFAULT_SETTINGS, 'market')).toBe('US, then UK');
        expect(rowValue(DEFAULT_SETTINGS, 'ranking')).toBe('Balanced');
        expect(rowValue(DEFAULT_SETTINGS, 'variety')).toBe('Up to 2 per genre');
    });

    it('round-trips every option of every picker', () => {
        const kinds: PickerKind[] = ['audio', 'captions', 'quality', 'rating', 'market', 'ranking', 'variety'];
        for (const kind of kinds) {
            const options = pickerOptions(kind);
            for (let index = 0; index < options.length; index += 1) {
                const next = applied(DEFAULT_SETTINGS, kind, index);
                expect(pickerIndex(next, kind)).toBe(index);
                expect(rowValue(next, kind)).toBe(options[index]?.label);
            }
        }
    });

    it('writes each value into the setting that reads it', () => {
        const quality = applied(DEFAULT_SETTINGS, 'quality', QUALITIES.indexOf(1080));
        expect(quality.defaultQuality).toBe(1080);
        expect(quality.recommendation).toEqual(DEFAULT_SETTINGS.recommendation);

        const rating = applied(DEFAULT_SETTINGS, 'rating', 3);
        expect(rating.recommendation.minRating).toBe(8);
        expect(rating.recommendation.market).toBe('us_uk');

        // Auto, English, Italian, Afrikaans (29.2's order).
        expect(applied(DEFAULT_SETTINGS, 'audio', 2).audioLanguage).toBe('it');
        const audio = applied(DEFAULT_SETTINGS, 'audio', 3);
        expect(audio.audioLanguage).toBe('af');
        expect(audio.recommendation).toEqual(DEFAULT_SETTINGS.recommendation);

        const anime = applied(DEFAULT_SETTINGS, 'captions', 1);
        expect(anime.captionLanguage).toBe('en');
    });

    it('clamps an index outside the menu', () => {
        expect(applied(DEFAULT_SETTINGS, 'ranking', 99).recommendation.ranking).toBe('fresh');
        expect(applied(DEFAULT_SETTINGS, 'ranking', -4).recommendation.ranking).toBe('balanced');
    });

    it('restores the five recommendation values and nothing else', () => {
        const changed = { ...DEFAULT_SETTINGS, autoplay: false, blockMature: false, audioLanguage: 'fr' };
        const restored = restoredRecommendation({
            ...changed,
            recommendation: { minRating: 8, includeAnime: true, market: 'uk', ranking: 'fresh', variety: 'strict' },
        });
        expect(restored.recommendation).toEqual(DEFAULT_SETTINGS.recommendation);
        expect(restored.audioLanguage).toBe('fr');
        expect(restored.autoplay).toBe(false);
        expect(restored.blockMature).toBe(false);
    });

    it('titles and hints every picker', () => {
        for (const kind of ['audio', 'captions', 'quality', 'rating', 'market', 'ranking', 'variety'] as PickerKind[]) {
            expect(pickerTitle(kind).length).toBeGreaterThan(0);
            expect(pickerHint(kind).length).toBeGreaterThan(0);
        }
        expect(pickerTitle('quality')).toBe('Video quality');
        expect(pickerTitle('rating')).toBe('Minimum rating');
        expect(QUALITY_LABELS[3]).toBe('1080p');
    });
});

describe('settings store', () => {
    it('collapses the animation durations when the switch goes off and back on', () => {
        useSettings.getState().update({ animations: false });
        expect(useMotionStore.getState().animations).toBe(false);
        useSettings.getState().replace({ ...useSettings.getState().settings, animations: true });
        expect(useMotionStore.getState().animations).toBe(true);
    });

    it('decodes a hand-edited file back to the offered ranges', () => {
        const decoded = decodeSettings(
            JSON.stringify({
                blockMature: false,
                defaultQuality: 999,
                recommendation: {
                    minRating: 9,
                    includeAnime: true,
                    market: 'nope',
                    ranking: 'fresh',
                    variety: 'strict',
                },
            }),
        );
        expect(decoded.blockMature).toBe(false);
        expect(decoded.defaultQuality).toBe(DEFAULT_SETTINGS.defaultQuality);
        expect(decoded.recommendation.minRating).toBe(7);
        expect(decoded.recommendation.includeAnime).toBe(true);
        expect(decoded.recommendation.market).toBe('us_uk');
        expect(decoded.recommendation.ranking).toBe('fresh');
        expect(decoded.recommendation.variety).toBe('strict');
    });
});
