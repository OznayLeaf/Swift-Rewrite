import { BP, breakpointFor, contentWidth, gridColumns, METRICS, metricsFor } from '../src/theme/layout';

describe('breakpointFor', () => {
    it('is compact below 600 and medium from 600', () => {
        expect(breakpointFor(0)).toBe('compact');
        expect(breakpointFor(390)).toBe('compact');
        expect(breakpointFor(BP.medium - 1)).toBe('compact');
        expect(breakpointFor(BP.medium)).toBe('medium');
    });

    it('switches at 1024 and 1440', () => {
        expect(breakpointFor(820)).toBe('medium');
        expect(breakpointFor(BP.expanded - 1)).toBe('medium');
        expect(breakpointFor(BP.expanded)).toBe('expanded');
        expect(breakpointFor(BP.large - 1)).toBe('expanded');
        expect(breakpointFor(BP.large)).toBe('large');
        expect(breakpointFor(1920)).toBe('large');
    });
});

describe('metrics', () => {
    it('matches the reference table', () => {
        expect(METRICS.compact).toMatchObject({
            gutter: 16,
            shelfCardW: 132,
            shelfCardH: 246,
            heroH: 384,
            navWidth: 0,
        });
        expect(METRICS.medium).toMatchObject({ gutter: 24, shelfCardW: 148, heroH: 440, navWidth: 80 });
        expect(METRICS.expanded).toMatchObject({
            gutter: 32,
            shelfCardW: 168,
            heroH: 520,
            maxContent: 0,
            navWidth: 80,
        });
        expect(METRICS.large).toMatchObject({
            gutter: 40,
            shelfCardW: 184,
            heroH: 560,
            maxContent: 0,
            navWidth: 80,
        });
    });

    it('caps the content width and subtracts the navigation', () => {
        expect(contentWidth('compact', 390)).toBe(390);
        expect(contentWidth('expanded', 1100)).toBe(1100 - 80);
        expect(contentWidth('expanded', 1920)).toBe(1920 - 80);
        expect(contentWidth('large', 2560)).toBe(2560 - 80);
    });

    it('gives compact a fixed two columns', () => {
        expect(gridColumns('compact', 390)).toBe(2);
        expect(gridColumns('compact', 1280)).toBe(2);
    });

    it('computes columns with the clamp formula at each breakpoint', () => {
        // medium 820: content 820-80=740, inner 740-48=692, gap 12 → (692+12)/162 = 4.3 → 4
        expect(gridColumns('medium', 820)).toBe(4);
        // expanded 1280: content 1048, inner 984, gap 16 → (984+16)/166 = 6.0 → 6
        expect(gridColumns('expanded', 1280)).toBe(6);
        // large 1920: content 1600, inner 1520, gap 16 → 9.2 → capped at 8
        expect(gridColumns('large', 1920)).toBe(8);
    });

    it('reports isCompact from the breakpoint', () => {
        expect(metricsFor('compact', 390).isCompact).toBe(true);
        expect(metricsFor('medium', 820).isCompact).toBe(false);
        expect(metricsFor('large', 2560).bp).toBe('large');
    });
});
