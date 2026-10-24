// The character-cell display's memory: a layer of cells, each a glyph in a colour (and a background,
// if any), or a light: a brightness the shader turns into a glyph from the ramp, denser the brighter.
// Two layers make a frame: the document's (as tall as the page, scrolled by the GPU) and the
// viewport's (what is fixed on screen: the header, a popup, a toast). Plain typed arrays, uploaded as
// textures; nothing here touches WebGL or the DOM, so it is tested as it is.

/** Which glyph index each character has in the atlas, given out as characters turn up. Index 0 is
 * no glyph; the ramp (ramp.ts) takes the next RAMP slots; characters follow. */
export class Charset {
  private readonly idx = new Map<string, number>();
  readonly chars: string[] = [];
  /** Set when a character was added since the atlas was last drawn. */
  dirty = false;
  constructor(readonly first: number) {}
  index(ch: string): number {
    let i = this.idx.get(ch);
    if (i === undefined) {
      i = this.first + this.chars.length;
      this.idx.set(ch, i);
      this.chars.push(ch);
      this.dirty = true;
    }
    return i;
  }
}

export type RGB = [number, number, number];

export const BOLD = 1, HAS_BG = 2, LIGHT = 4;

/** cols x rows cells. Per cell: the glyph's index (two bytes), flags, and a light (0..255) in `a`;
 * the foreground in `fg`; the background in `bg` where HAS_BG is set. */
export class Layer {
  a: Uint8Array;
  fg: Uint8Array;
  bg: Uint8Array;
  constructor(public cols: number, public rows: number) {
    this.a = new Uint8Array(cols * rows * 4);
    this.fg = new Uint8Array(cols * rows * 4);
    this.bg = new Uint8Array(cols * rows * 4);
  }
  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) { this.clear(); return; }
    this.cols = cols; this.rows = rows;
    this.a = new Uint8Array(cols * rows * 4);
    this.fg = new Uint8Array(cols * rows * 4);
    this.bg = new Uint8Array(cols * rows * 4);
  }
  clear(): void { this.a.fill(0); this.fg.fill(0); this.bg.fill(0); }
  private at(r: number, c: number): number { return r >= 0 && r < this.rows && c >= 0 && c < this.cols ? (r * this.cols + c) * 4 : -1; }

  /** A glyph in a colour; bold if asked. A space clears the glyph and leaves any background. */
  glyph(r: number, c: number, index: number, fg: RGB, bold = false): void {
    const i = this.at(r, c);
    if (i < 0) return;
    this.a[i] = index & 255; this.a[i + 1] = index >> 8;
    this.a[i + 2] = (this.a[i + 2] & HAS_BG) | (bold ? BOLD : 0);
    this.a[i + 3] = 0;
    this.fg[i] = fg[0]; this.fg[i + 1] = fg[1]; this.fg[i + 2] = fg[2]; this.fg[i + 3] = 255;
  }
  /** A light: no glyph of its own, a brightness (0..1) the shader writes a ramp glyph for. */
  light(r: number, c: number, lum: number, fg: RGB): void {
    const i = this.at(r, c);
    if (i < 0) return;
    this.a[i] = 0; this.a[i + 1] = 0;
    this.a[i + 2] = (this.a[i + 2] & HAS_BG) | LIGHT;
    this.a[i + 3] = Math.round(Math.max(0, Math.min(1, lum)) * 255);
    this.fg[i] = fg[0]; this.fg[i + 1] = fg[1]; this.fg[i + 2] = fg[2]; this.fg[i + 3] = 255;
  }
  /** A background over a rectangle of cells (inclusive). */
  fill(r0: number, c0: number, r1: number, c1: number, bg: RGB): void {
    for (let r = Math.max(0, r0); r <= Math.min(this.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(this.cols - 1, c1); c++) {
      const i = (r * this.cols + c) * 4;
      this.a[i + 2] |= HAS_BG;
      this.bg[i] = bg[0]; this.bg[i + 1] = bg[1]; this.bg[i + 2] = bg[2]; this.bg[i + 3] = 255;
    }
  }
  /** No glyph, no light, no background. */
  erase(r0: number, c0: number, r1: number, c1: number): void {
    for (let r = Math.max(0, r0); r <= Math.min(this.rows - 1, r1); r++) {
      const i = (r * this.cols + Math.max(0, c0)) * 4, j = (r * this.cols + Math.min(this.cols - 1, c1) + 1) * 4;
      if (j > i) { this.a.fill(0, i, j); this.bg.fill(0, i, j); }
    }
  }
  has(r: number, c: number): boolean { const i = this.at(r, c); return i >= 0 && (this.a[i] !== 0 || this.a[i + 1] !== 0 || (this.a[i + 2] & (HAS_BG | LIGHT)) !== 0); }
  glyphAt(r: number, c: number): number { const i = this.at(r, c); return i < 0 ? 0 : this.a[i] | (this.a[i + 1] << 8); }
  lightAt(r: number, c: number): number { const i = this.at(r, c); return i < 0 || !(this.a[i + 2] & LIGHT) ? 0 : this.a[i + 3] / 255; }
}

/** The four sides of a frame and whether each is drawn, dashed or solid. */
export interface Sides { top: boolean; right: boolean; bottom: boolean; left: boolean; dashed: boolean }

const LINES = { solid: { h: "─", v: "│", tl: "┌", tr: "┐", bl: "└", br: "┘" }, dashed: { h: "┄", v: "┆", tl: "╭", tr: "╮", bl: "╰", br: "╯" } };

/** A frame on the edges of a rectangle of cells (inclusive), box-drawn; a corner only where both its
 * sides are drawn, else the side's own line runs to the end. */
export function frame(l: Layer, cs: Charset, r0: number, c0: number, r1: number, c1: number, s: Sides, fg: RGB): void {
  const k = s.dashed ? LINES.dashed : LINES.solid;
  const put = (r: number, c: number, ch: string): void => l.glyph(r, c, cs.index(ch), fg);
  if (r1 < r0 || c1 < c0) return;
  if (s.top) for (let c = c0; c <= c1; c++) put(r0, c, k.h);
  if (s.bottom) for (let c = c0; c <= c1; c++) put(r1, c, k.h);
  if (s.left) for (let r = r0; r <= r1; r++) put(r, c0, k.v);
  if (s.right) for (let r = r0; r <= r1; r++) put(r, c1, k.v);
  if (r1 > r0 && c1 > c0) {
    if (s.top && s.left) put(r0, c0, k.tl);
    if (s.top && s.right) put(r0, c1, k.tr);
    if (s.bottom && s.left) put(r1, c0, k.bl);
    if (s.bottom && s.right) put(r1, c1, k.br);
  }
}

/** "rgb(r, g, b)" or "rgba(r, g, b, a)" as the computed style gives it; null when transparent. */
export function rgb(s: string): RGB | null {
  const m = s.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?/);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  if (a < 0.05) return null;
  return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
}

/** A colour at `k` of its strength over the display's black (an alpha, flattened). */
export const dim = (c: RGB, k: number, bg: RGB = [7, 9, 10]): RGB => [0, 1, 2].map((i) => Math.round(bg[i] + (c[i] - bg[i]) * k)) as RGB;

// ---------- the diagrams' classes (grid.ts, svg.ts) as colours ----------

const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
/** Each role's full colour (ascii.css's tokens, the mode's palette). */
export const ROLE: Record<string, RGB> = {
  entry: hex("#6fd3e8"), attack: hex("#ff6a5f"), detect: hex("#f5bd4f"), record: hex("#7ee08f"), respond: hex("#7ee08f"), response: hex("#7ee08f"),
  incident: hex("#ff6a5f"), neutral: hex("#c9d4c5"), plain: hex("#c9d4c5"), path: hex("#c9d4c5"),
  site: hex("#7ee08f"), project: hex("#ff9a5f"), lab: hex("#c792ea"), work: hex("#f08bb4"),
};
export const TEXT: RGB = hex("#c9d4c5"), FAINT: RGB = hex("#6b7a6e"), ZONE: RGB = hex("#3a463e"), NEUTRAL: RGB = hex("#9aa59c"), INK: RGB = hex("#07090a");

/** What a diagram cell with these classes is: its colour and weight, and the light it gives off
 * (a packet's head and trail, a box lit by its state: light instead of a glyph, so the shader writes
 * the glyph the brightness earns). */
export function tone(cls: string, ch: string): { fg: RGB; bold: boolean; lum: number; bg: RGB | null } {
  const role = cls.match(/\b[br]-([a-z]+)/)?.[1] ?? "";
  const full = ROLE[role] ?? TEXT;
  const lit = /\b(hot|pk|on|focus)\b/.test(cls);
  const title = /-t\b/.test(cls), sub = /-s\b/.test(cls);
  if (/\binv\b/.test(cls)) return { fg: INK, bold: true, lum: 0, bg: full };
  // The inside of a lit box: a faint light in its colour, so a lit node is the denser one.
  if (/\bfill\b/.test(cls)) return { fg: full, bold: false, lum: /\bfocus\b/.test(cls) ? 0.3 : 0.2, bg: null };
  if (/\bpk\b/.test(cls)) return { fg: full, bold: true, lum: 1, bg: null };
  if (/\bhot\b/.test(cls) && /[▓▒░]/.test(ch)) return { fg: full, bold: false, lum: ch === "▓" ? 0.72 : ch === "▒" ? 0.46 : 0.26, bg: null };
  if (/\bz-t\b/.test(cls)) return { fg: NEUTRAL, bold: true, lum: 0, bg: null };
  if (/\bz-s\b/.test(cls) || /\blbl\b/.test(cls)) return { fg: FAINT, bold: false, lum: 0, bg: null };
  if (/\bz\b/.test(cls)) return { fg: ZONE, bold: false, lum: 0, bg: null };
  if (title) return { fg: full, bold: true, lum: 0, bg: null };
  if (sub) return { fg: lit ? TEXT : FAINT, bold: false, lum: 0, bg: null };
  // A frame or a line: dim at rest, its full colour when lit, reached or focused.
  return { fg: lit ? full : dim(full, 0.42), bold: lit, lum: 0, bg: null };
}
