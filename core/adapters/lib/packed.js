/**
 * Dean Edwards' `p.a.c.k.e.r` unpacker (pure string substitution).
 *
 * Several file hosts (StreamWish, MixDrop, Supervideo, Fastream, and relatives)
 * hide the player setup inside a packed script:
 *
 *   eval(function(p,a,c,k,e,d){...}('PAYLOAD',RADIX,COUNT,'k0|k1|...'.split('|'),0,{}))
 *
 * The packer replaces every dictionary word in the payload with its index
 * written in base RADIX. Unpacking is the inverse substitution only — the
 * packed code is never executed, so a hostile page cannot run anything in
 * the app's JS context. (Server-side extractors sometimes eval the block in
 * a sandbox instead; that option does not exist in Hermes and is rejected
 * here on purpose.)
 */

/** One packed block: payload, radix, count and the `|`-joined dictionary. */
function packedRegExp(global) {
    return new RegExp(
        String.raw`eval\(function\(p,a,c,k,e,d\)[\s\S]*?return\s+p\s*\}\(\s*'((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\s*\.split\s*\(\s*'\|'\s*\)`,
        global ? 'g' : '',
    );
}

/** Undo the quoting of a JS single-quoted string literal (packed payloads only). */
export function unquotePackedString(value) {
    let out = '';
    for (let i = 0; i < value.length; i += 1) {
        const ch = value[i];
        if (ch !== '\\' || i + 1 >= value.length) {
            out += ch;
            continue;
        }
        const next = value[i + 1];
        i += 1;
        if (next === 'n') out += '\n';
        else if (next === 'r') out += '\r';
        else if (next === 't') out += '\t';
        else out += next;
    }
    return out;
}

/**
 * Digit values in the packer's base-N alphabet: 0-9, then a-z, then A-Z.
 * `$` is the packer's extra digit when the radix exceeds the alphanumerics.
 */
function digitValue(ch) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) return code - 48;
    if (code >= 97 && code <= 122) return code - 97 + 10;
    if (code >= 65 && code <= 90) return code - 65 + 36;
    if (ch === '$') return 62;
    return -1;
}

function decodeToken(token, radix) {
    let value = 0;
    for (const ch of token) {
        const digit = digitValue(ch);
        if (digit < 0 || digit >= radix) return -1;
        value = value * radix + digit;
    }
    return value;
}

/**
 * Substitute dictionary words back into one packed payload. A token whose
 * index has no (or an empty) dictionary entry is left untouched: the packer
 * only encodes words it collected, and partial payloads must not grow holes.
 */
export function unpackPayload(payload, radix, keywords) {
    if (!Number.isInteger(radix) || radix < 2 || radix > 63) return payload;
    return payload.replace(/\b\w+\b/g, (token) => {
        const index = decodeToken(token, radix);
        if (index < 0 || index >= keywords.length) return token;
        const word = keywords[index];
        return word ? word : token;
    });
}

/** Every unpacked packed block in a page, in document order. */
export function unpackedBlocks(html) {
    if (!html) return [];
    const blocks = [];
    for (const match of html.matchAll(packedRegExp(true))) {
        const payload = unquotePackedString(match[1] ?? '');
        const radix = Number(match[2]);
        const keywords = unquotePackedString(match[4] ?? '').split('|');
        blocks.push(unpackPayload(payload, radix, keywords));
    }
    return blocks;
}

/** True when the text carries at least one packed block. */
export function hasPackedBlock(html) {
    return html ? packedRegExp(false).test(html) : false;
}

/**
 * The first regex capture group found in any unpacked block (or in the raw
 * page when nothing is packed), which is the shape most file-host players use.
 */
export function firstMatchInPacked(html, pattern) {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    const re = new RegExp(pattern.source, flags);
    for (const block of unpackedBlocks(html)) {
        const match = re.exec(block);
        if (match) return match;
    }
    re.lastIndex = 0;
    return re.exec(html ?? '');
}
