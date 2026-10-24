// The glyphs the display draws with, chosen by how much ink each puts in a cell, and the small
// decisions about how hard the display works. Plain functions: the WebGL side (index.ts) measures and
// draws, this picks.

/** The characters a cell may show, from which the ramp is picked by measured coverage. All in LabMono's
 * subset, so no cell ever falls back to another font's shape; no dash, so a run of one ramp level never
 * reads as a line (lines are DIRECTIONS, drawn where the light has an edge). */
export const CANDIDATES = [..." .·:;~=+*oxc%#@$&8BWM"];

/** The glyphs for a cell on a line: a horizontal, a rising, a vertical and a falling edge, in the order
 * the cell shader counts angles (0, 45, 90, 135 degrees). */
export const DIRECTIONS = ["-", "/", "|", "\\"];

/** `n` glyphs stepping evenly in coverage from the faintest to the heaviest, each used once, lightest
 * first. A blank is never in the ramp: the shader leaves a cell dark below its threshold itself. */
export function chooseRamp(ink: [string, number][], n: number): [string, number][] {
  const cov = ink.filter(([ch, v]) => ch !== " " && v > 0).sort((a, b) => a[1] - b[1]);
  if (cov.length <= n) return cov;
  const lo = cov[0][1], hi = cov[cov.length - 1][1];
  const used = new Set<string>();
  const out: [string, number][] = [];
  for (let i = 0; i < n; i++) {
    // Slightly more glyphs at the faint end, where the floor and the glow live.
    const want = lo + (hi - lo) * Math.pow(i / (n - 1), 1.15);
    let best: [string, number] | null = null;
    for (const e of cov) if (!used.has(e[0]) && (!best || Math.abs(e[1] - want) < Math.abs(best[1] - want))) best = e;
    if (best) { used.add(best[0]); out.push(best); }
  }
  return out.sort((a, b) => a[1] - b[1]);
}

/** The device pixel ratio the display draws at: the screen's, capped so a 3x phone does not paint nine
 * glyph pixels where one and a half will read the same. */
export const pickDpr = (dpr: number, cap = 1.5): number => Math.max(1, Math.min(cap, dpr || 1));

/** Whether a frame is due at `now`, the last one having been drawn at `last`, at `fps` frames a second
 * at most (a little under the period, so a 60 Hz screen settles on every second frame, not every third). */
export const due = (now: number, last: number, fps: number): boolean => now - last >= 1000 / fps - 2;

/** The display's cell in CSS pixels. One size everywhere: the page's own text in the mode is set in
 * the same cell, so a word and the glyph next to it are the same kind of thing. */
export const CELL = { w: 8, h: 16 };

/** The font size at which LabMono's advance is one cell wide, from a measured advance per px. */
export const fontPx = (advancePerPx: number): number => CELL.w / (advancePerPx || 0.602);
