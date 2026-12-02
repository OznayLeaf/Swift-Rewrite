/**
 * Language names and codes, in one place (architecture.md 29.2).
 *
 * The Settings pickers name a language, the player's Audio and Subtitles menus
 * name one too, and a stream's own track metadata uses a third spelling:
 * providers send `LANGUAGE="ita"`, `en`, or only a label ("English [Forced]").
 * Everything normalises to the two-letter ISO 639-1 code here before anything
 * compares it, so a code the picker saves is the code the player searches for.
 */

export interface Language {
    code: string;
    name: string;
}

/**
 * English and Italian lead because every source this app resolves carries
 * Italian audio first and English is the preferred default; the rest follow in
 * English-name order.
 */
export const LANGUAGES: readonly Language[] = [
    { code: 'en', name: 'English' },
    { code: 'it', name: 'Italian' },
    { code: 'af', name: 'Afrikaans' },
    { code: 'sq', name: 'Albanian' },
    { code: 'ar', name: 'Arabic' },
    { code: 'hy', name: 'Armenian' },
    { code: 'az', name: 'Azerbaijani' },
    { code: 'eu', name: 'Basque' },
    { code: 'be', name: 'Belarusian' },
    { code: 'bn', name: 'Bengali' },
    { code: 'bs', name: 'Bosnian' },
    { code: 'bg', name: 'Bulgarian' },
    { code: 'my', name: 'Burmese' },
    { code: 'ca', name: 'Catalan' },
    { code: 'zh', name: 'Chinese' },
    { code: 'hr', name: 'Croatian' },
    { code: 'cs', name: 'Czech' },
    { code: 'da', name: 'Danish' },
    { code: 'nl', name: 'Dutch' },
    { code: 'et', name: 'Estonian' },
    { code: 'fil', name: 'Filipino' },
    { code: 'fi', name: 'Finnish' },
    { code: 'fr', name: 'French' },
    { code: 'gl', name: 'Galician' },
    { code: 'ka', name: 'Georgian' },
    { code: 'de', name: 'German' },
    { code: 'el', name: 'Greek' },
    { code: 'gu', name: 'Gujarati' },
    { code: 'he', name: 'Hebrew' },
    { code: 'hi', name: 'Hindi' },
    { code: 'hu', name: 'Hungarian' },
    { code: 'is', name: 'Icelandic' },
    { code: 'id', name: 'Indonesian' },
    { code: 'ga', name: 'Irish' },
    { code: 'ja', name: 'Japanese' },
    { code: 'kn', name: 'Kannada' },
    { code: 'kk', name: 'Kazakh' },
    { code: 'km', name: 'Khmer' },
    { code: 'ko', name: 'Korean' },
    { code: 'ky', name: 'Kyrgyz' },
    { code: 'lo', name: 'Lao' },
    { code: 'lv', name: 'Latvian' },
    { code: 'lt', name: 'Lithuanian' },
    { code: 'mk', name: 'Macedonian' },
    { code: 'ms', name: 'Malay' },
    { code: 'ml', name: 'Malayalam' },
    { code: 'mr', name: 'Marathi' },
    { code: 'mn', name: 'Mongolian' },
    { code: 'ne', name: 'Nepali' },
    { code: 'no', name: 'Norwegian' },
    { code: 'fa', name: 'Persian' },
    { code: 'pl', name: 'Polish' },
    { code: 'pt', name: 'Portuguese' },
    { code: 'pa', name: 'Punjabi' },
    { code: 'ro', name: 'Romanian' },
    { code: 'ru', name: 'Russian' },
    { code: 'sr', name: 'Serbian' },
    { code: 'sk', name: 'Slovak' },
    { code: 'sl', name: 'Slovenian' },
    { code: 'es', name: 'Spanish' },
    { code: 'sw', name: 'Swahili' },
    { code: 'sv', name: 'Swedish' },
    { code: 'ta', name: 'Tamil' },
    { code: 'te', name: 'Telugu' },
    { code: 'th', name: 'Thai' },
    { code: 'tr', name: 'Turkish' },
    { code: 'uk', name: 'Ukrainian' },
    { code: 'ur', name: 'Urdu' },
    { code: 'uz', name: 'Uzbek' },
    { code: 'vi', name: 'Vietnamese' },
    { code: 'cy', name: 'Welsh' },
    { code: 'zu', name: 'Zulu' },
];

/** ISO 639-2 (bibliographic and terminology) codes and their 639-1 pair. */
const THREE_LETTER: Readonly<Record<string, string>> = {
    afr: 'af',
    sqi: 'sq',
    alb: 'sq',
    ara: 'ar',
    hye: 'hy',
    arm: 'hy',
    aze: 'az',
    eus: 'eu',
    baq: 'eu',
    bel: 'be',
    ben: 'bn',
    bos: 'bs',
    bul: 'bg',
    mya: 'my',
    bur: 'my',
    cat: 'ca',
    zho: 'zh',
    chi: 'zh',
    hrv: 'hr',
    ces: 'cs',
    cze: 'cs',
    dan: 'da',
    nld: 'nl',
    dut: 'nl',
    est: 'et',
    fil: 'fil',
    tgl: 'fil',
    fin: 'fi',
    fra: 'fr',
    fre: 'fr',
    glg: 'gl',
    kat: 'ka',
    geo: 'ka',
    deu: 'de',
    ger: 'de',
    ell: 'el',
    gre: 'el',
    guj: 'gu',
    heb: 'he',
    hin: 'hi',
    hun: 'hu',
    isl: 'is',
    ice: 'is',
    ind: 'id',
    gle: 'ga',
    iri: 'ga',
    jpn: 'ja',
    kan: 'kn',
    kaz: 'kk',
    khm: 'km',
    kor: 'ko',
    kir: 'ky',
    lao: 'lo',
    lav: 'lv',
    lit: 'lt',
    mkd: 'mk',
    mac: 'mk',
    msa: 'ms',
    may: 'ms',
    mal: 'ml',
    mar: 'mr',
    mon: 'mn',
    nep: 'ne',
    nor: 'no',
    fas: 'fa',
    per: 'fa',
    pol: 'pl',
    por: 'pt',
    pan: 'pa',
    ron: 'ro',
    rum: 'ro',
    rus: 'ru',
    srp: 'sr',
    slk: 'sk',
    slo: 'sk',
    slv: 'sl',
    spa: 'es',
    swa: 'sw',
    swe: 'sv',
    tam: 'ta',
    tel: 'te',
    tha: 'th',
    tur: 'tr',
    ukr: 'uk',
    urd: 'ur',
    uzb: 'uz',
    vie: 'vi',
    cym: 'cy',
    wel: 'cy',
    zul: 'zu',
    eng: 'en',
    ita: 'it',
};

const BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language.name]));

/**
 * `"ita"`, `"ita-IT"` and `"it"` are one language. Unknown codes are kept
 * lowercased rather than dropped: a stream may use a code the list has never
 * heard of, and the menu must still offer it. Empty is `null`.
 */
export function normalize(code: string): string | null {
    const first = code.trim().split(/[-_]/)[0]?.toLowerCase() ?? '';
    if (!first) return null;
    return THREE_LETTER[first] ?? first;
}

/** The list's name, else the code uppercased. */
export function displayName(code: string): string {
    const normalized = normalize(code);
    if (!normalized) return '';
    return BY_CODE.get(normalized) ?? normalized.toUpperCase();
}

/**
 * A track label without the qualifier providers hang off it: `"Italian
 * [Forced]"` and `"English (SDH)"` are the same language. A qualifier flavour
 * cannot be chosen between by language, so it must not become a second entry.
 */
export function stripQualifier(label: string): string {
    const trimmed = label.trim();
    const cut = Math.max(trimmed.lastIndexOf('['), trimmed.lastIndexOf('('));
    if (cut <= 0) return trimmed;
    const tail = trimmed.slice(cut);
    if (!tail.endsWith(']') && !tail.endsWith(')')) return trimmed;
    return trimmed.slice(0, cut).trimEnd();
}

const BY_NAME: Readonly<Record<string, string>> = {
    english: 'en',
    italian: 'it',
    italiano: 'it',
    afrikaans: 'af',
    albanian: 'sq',
    shqip: 'sq',
    arabic: 'ar',
    armenian: 'hy',
    azerbaijani: 'az',
    basque: 'eu',
    euskara: 'eu',
    belarusian: 'be',
    bengali: 'bn',
    bangla: 'bn',
    bosnian: 'bs',
    bulgarian: 'bg',
    burmese: 'my',
    catalan: 'ca',
    catala: 'ca',
    català: 'ca',
    chinese: 'zh',
    mandarin: 'zh',
    cantonese: 'zh',
    croatian: 'hr',
    czech: 'cs',
    danish: 'da',
    dutch: 'nl',
    flemish: 'nl',
    estonian: 'et',
    filipino: 'fil',
    tagalog: 'fil',
    finnish: 'fi',
    french: 'fr',
    francais: 'fr',
    français: 'fr',
    galician: 'gl',
    galego: 'gl',
    georgian: 'ka',
    german: 'de',
    deutsch: 'de',
    greek: 'el',
    gujarati: 'gu',
    hebrew: 'he',
    hindi: 'hi',
    hungarian: 'hu',
    magyar: 'hu',
    icelandic: 'is',
    indonesian: 'id',
    'bahasa indonesia': 'id',
    irish: 'ga',
    gaeilge: 'ga',
    japanese: 'ja',
    kannada: 'kn',
    kazakh: 'kk',
    khmer: 'km',
    cambodian: 'km',
    korean: 'ko',
    kyrgyz: 'ky',
    lao: 'lo',
    laotian: 'lo',
    latvian: 'lv',
    lithuanian: 'lt',
    macedonian: 'mk',
    malay: 'ms',
    'bahasa melayu': 'ms',
    malayalam: 'ml',
    marathi: 'mr',
    mongolian: 'mn',
    nepali: 'ne',
    nepalese: 'ne',
    norwegian: 'no',
    norsk: 'no',
    persian: 'fa',
    farsi: 'fa',
    polish: 'pl',
    polski: 'pl',
    portuguese: 'pt',
    portugues: 'pt',
    português: 'pt',
    punjabi: 'pa',
    panjabi: 'pa',
    romanian: 'ro',
    russian: 'ru',
    russkiy: 'ru',
    serbian: 'sr',
    slovak: 'sk',
    slovenian: 'sl',
    slovene: 'sl',
    spanish: 'es',
    espanol: 'es',
    español: 'es',
    castellano: 'es',
    swahili: 'sw',
    kiswahili: 'sw',
    swedish: 'sv',
    svenska: 'sv',
    tamil: 'ta',
    telugu: 'te',
    thai: 'th',
    turkish: 'tr',
    turkce: 'tr',
    türkçe: 'tr',
    ukrainian: 'uk',
    urdu: 'ur',
    uzbek: 'uz',
    vietnamese: 'vi',
    welsh: 'cy',
    cymraeg: 'cy',
    zulu: 'zu',
    isizulu: 'zu',
};

/**
 * The code behind a display label, e.g. `"Greek"` → `"el"`. Providers that send
 * no language at all still send a label, and without this every one of their
 * tracks would look like the same unknown language.
 */
export function codeForName(label: string): string | null {
    const key = stripQualifier(label).toLowerCase();
    if (!key) return null;
    return BY_NAME[key] ?? null;
}

/** `"Eng"`, `"Ita"`: the first three letters, for a player menu pill. */
export function shortName(code: string): string {
    const name = displayName(code);
    if (!name) return '';
    const first = name.charAt(0);
    return first.toUpperCase() + name.slice(1, 3);
}
