import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOVE_QUALITY_META } from '../../src/engine/classification';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG 2.1 contrast ratio formula: (L1 + 0.05) / (L2 + 0.05)
 */
function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseThemeCssTokens(css: string, themeName: string): Record<string, string> {
  const re = new RegExp(`\\[data-theme="${themeName}"\\]\\s*\\{([\\s\\S]*?)\\}`, 'm');
  const match = css.match(re);
  if (!match) throw new Error(`Theme block [data-theme="${themeName}"] not found in index.css`);
  const tokens: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/);
    if (m) tokens[m[1]] = m[2];
  }
  return tokens;
}

describe('WCAG 2.1 AA Contrast Compliance', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../src/index.css'), 'utf8');

  const themes = [
    { id: 'editorial', isDark: false },
    { id: 'linear', isDark: true },
    { id: 'warm', isDark: true },
    { id: 'swiss', isDark: false },
  ] as const;

  for (const { id, isDark } of themes) {
    it(`theme "${id}" passes WCAG AA (>= 4.5:1) for all text, accent, highlight, and status tokens`, () => {
      const t = parseThemeCssTokens(css, id);

      // Primary, secondary, and muted text on bg, surface, and surface-2
      for (const surfaceKey of ['--bg', '--surface', '--surface-2'] as const) {
        const bg = t[surfaceKey];
        expect(contrastRatio(t['--text'], bg), `${id}: --text on ${surfaceKey}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--text-secondary'], bg), `${id}: --text-secondary on ${surfaceKey}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--text-muted'], bg), `${id}: --text-muted on ${surfaceKey}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--highlight'], bg), `${id}: --highlight on ${surfaceKey}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--status-ok'], bg), `${id}: --status-ok on ${surfaceKey}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t['--status-warn'], bg), `${id}: --status-warn on ${surfaceKey}`).toBeGreaterThanOrEqual(4.5);
      }

      // Primary accent CTA button
      expect(contrastRatio(t['--accent-fg'], t['--accent']), `${id}: --accent-fg on --accent`).toBeGreaterThanOrEqual(4.5);

      // Eval bar text on white & black fills
      expect(contrastRatio(t['--eval-white-text'], t['--eval-white']), `${id}: eval white`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t['--eval-black-text'], t['--eval-black']), `${id}: eval black`).toBeGreaterThanOrEqual(4.5);

      // Move quality text labels on theme surface
      for (const [q, meta] of Object.entries(MOVE_QUALITY_META)) {
        const labelColor = isDark ? meta.textOnDark : meta.textOnLight;
        expect(
          contrastRatio(labelColor, t['--surface']),
          `${id}: quality "${q}" text on --surface`
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('all move quality badges pass WCAG AA (>= 4.5:1) for glyph inside badge circle', () => {
    for (const [q, meta] of Object.entries(MOVE_QUALITY_META)) {
      expect(
        contrastRatio(meta.badgeFg, meta.color),
        `badge "${q}" (${meta.badgeFg} on ${meta.color})`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
