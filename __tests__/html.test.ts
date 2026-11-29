import fs from 'node:fs';
import path from 'node:path';

import {
    anchors,
    anchorsWithClass,
    attributeValue,
    findTag,
    splitBlocks,
    text,
    textOfId,
} from '../core/adapters/lib/html.js';

/**
 * The four HTML operations 4KHDHub needs, plus the regression that made this file
 * exist: the "no `id=download` element" fallback called a helper it had not
 * imported, the `ReferenceError` was swallowed by `Promise.allSettled`, and the
 * link simply vanished. Unit-testing the helper cannot catch that, so the last
 * block checks every adapter's imports against the helpers it calls.
 */

const PAGE = `<html><body>
<h3 class="movie-card-title">Fight Club</h3>
<div class="movie-card-meta">1999</div>
<a href="/fight-club" class="movie-card"><h3>Fight Club</h3><span class="movie-card-meta">1999</span></a>
<a href="/other" class="movie-card"><h3>Fight Club 2</h3><span class="movie-card-meta">2026</span></a>
<div id="download"><a href="https://hubcloud.test/drive/abc">HubCloud</a></div>
<div class="card-header">Movie.Name.1999.1080p.WEB-DL.x264</div>
<i id="size">1.4 GB</i>
<a class="btn btn-primary" href="https://hubcloud.test/drive/abc"><span>Download File</span></a>
</body></html>`;

describe('text', () => {
    it('strips tags and scripts, resolves entities and collapses whitespace', () => {
        expect(text('<p>hello   <b>world</b></p>')).toBe('hello world');
        expect(text('<script>var x = "<p>no</p>";</script>yes')).toBe('yes');
        expect(text('a &amp; b &lt;c&gt; &#65;')).toBe('a & b <c> A');
    });

    it('returns an empty string for empty input', () => {
        expect(text('')).toBe('');
        expect(text(undefined as unknown as string)).toBe('');
    });
});

describe('findTag and attributeValue', () => {
    it('finds the opening tag that carries an id', () => {
        const tag = findTag(PAGE, 'id', 'download');
        expect(tag).toContain('id="download"');
        expect(attributeValue(tag, 'href')).toBeNull();
    });

    it('finds a tag by class substring', () => {
        expect(findTag(PAGE, 'class', 'card-header')).toContain('card-header');
    });

    it('reads an attribute from an opening tag and handles entities', () => {
        expect(attributeValue('<a href="https://x.test/?a=1&amp;b=2">x</a>', 'href')).toBe('https://x.test/?a=1&b=2');
        expect(attributeValue('<a class="x">x</a>', 'href')).toBeNull();
    });
});

describe('textOfId', () => {
    it('returns the text of the element with that id', () => {
        expect(textOfId(PAGE, 'size')).toBe('1.4 GB');
        expect(textOfId(PAGE, 'nope')).toBe('');
    });
});

describe('anchors', () => {
    it('lists every anchor with its href and inner HTML', () => {
        const list = anchors(PAGE);
        expect(list).toHaveLength(4);
        expect(list[0]?.href).toBe('/fight-club');
        expect(list[0]?.inner).toContain('Fight Club');
    });

    it('filters by class and exposes the label', () => {
        const buttons = anchorsWithClass(PAGE, 'btn');
        expect(buttons).toHaveLength(1);
        expect(buttons[0]?.label).toBe('Download File');
        expect(buttons[0]?.href).toBe('https://hubcloud.test/drive/abc');
        expect(buttons[0]?.opening).toContain('btn-primary');
    });

    it('returns an empty list for a page without anchors', () => {
        expect(anchors('')).toEqual([]);
        expect(anchorsWithClass('<p>none</p>', 'btn')).toEqual([]);
    });
});

describe('splitBlocks', () => {
    it('splits a page into the blocks that start at each match', () => {
        const blocks = splitBlocks(PAGE, /<div[^>]*class="[^"]*card-header[^"]*"/);
        expect(blocks).toHaveLength(1);
        expect(blocks[0]?.body).toContain('1.4 GB');
    });
});

describe('adapter imports match the helpers they call', () => {
    const ADAPTER_DIR = path.join(process.cwd(), 'core', 'adapters');
    const HELPERS = ['text', 'findTag', 'attributeValue', 'textOfId', 'anchors', 'anchorsWithClass', 'splitBlocks'];
    const files = fs.readdirSync(ADAPTER_DIR).filter((file) => file.endsWith('.js'));

    it('finds the adapter sources', () => {
        expect(files.length).toBeGreaterThan(5);
    });

    for (const file of files) {
        it(`${file} imports every lib/html helper it calls`, () => {
            const source = fs.readFileSync(path.join(ADAPTER_DIR, file), 'utf8');
            const importBlock = /import\s*\{([^}]+)\}\s*from\s*'\.\/lib\/html\.js'/.exec(source)?.[1];
            // Files that do not use the helpers at all have nothing to check.
            if (!importBlock) return;
            const imported = new Set(
                importBlock
                    .split(',')
                    .map((name) => name.trim())
                    .filter(Boolean),
            );

            // `(?<![.\w])` skips method calls such as `response.text()`, which is
            // what made a naive `\btext\(` match in http.js.
            const called = HELPERS.filter((helper) => new RegExp(`(?<![.\\w])${helper}\\(`).test(source));
            const missing = called.filter((helper) => !imported.has(helper));
            expect({ file, missing }).toEqual({ file, missing: [] });
        });
    }
});
