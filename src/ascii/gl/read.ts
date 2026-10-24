// The page, read into cells. The DOM is laid out as usual (in the mode, in LabMono on the display's
// cell, ascii.css) and lies under the canvas unseen; this walks it and writes what it would show as
// cells: every character of text where the browser put it, every border as a box-drawn frame, every
// background as the cells' background, ::before and ::after words where they stand. Fixed and
// sticky elements go to the viewport layer at their screen position; the rest to the document layer
// at their page position. Read again only when the layout changes, not per frame.

import { BOLD, HAS_BG, type Charset, type Layer, frame, rgb } from "./screen";

export interface Reader {
  cs: Charset;
  /** Cell size in CSS px. */
  cw: number; ch: number;
  doc: Layer; view: Layer;
  /** Elements the display draws itself, or that are not to be seen: their subtrees are skipped. */
  skip: (el: Element) => boolean;
  /** Found while reading: the roots of fixed or sticky subtrees, re-read by readView on their own. */
  fixed: Element[];
  /** The cell after the last character of the first element matching this, for a cursor. */
  cursorAfter?: string;
  cursor: [number, number] | null;
}

const range = typeof document !== "undefined" ? document.createRange() : null;

/** `s` as the element shows it (text-transform). */
const transform = (s: string, t: string): string => (t === "uppercase" ? s.toUpperCase() : t === "lowercase" ? s.toLowerCase() : t === "capitalize" ? s.replace(/\b\p{L}/gu, (m) => m.toUpperCase()) : s);

/** The ::before or ::after of an element: its text, when it is a plain string. */
function pseudo(el: Element, which: "::before" | "::after"): string {
  const c = getComputedStyle(el, which).content;
  const m = c.match(/^"((?:[^"\\]|\\.)*)"$/) ?? c.match(/^'((?:[^'\\]|\\.)*)'$/);
  return m ? m[1].replace(/\\(.)/g, "$1") : "";
}

interface Ctx { layer: Layer; oy: number }

/** Reads `root`'s subtree into the reader's layers. */
export function read(rd: Reader, root: Element): void {
  rd.fixed.length = 0;
  rd.cursor = null;
  walk(rd, root, { layer: rd.doc, oy: scrollY }, true);
}

/** Reads only the fixed and sticky subtrees found by the last read, into the viewport layer. */
export function readView(rd: Reader): void {
  for (const el of rd.fixed) if (el.isConnected) walk(rd, el, { layer: rd.view, oy: 0 }, false, true);
}

type Span = { first: [number, number] | null; last: [number, number] | null };

function walk(rd: Reader, el: Element, ctx: Ctx, top: boolean, inFixed = false): Span {
  const span: Span = { first: null, last: null };
  if (rd.skip(el) || el instanceof SVGElement) return span;
  const cs = getComputedStyle(el);
  const pos = cs.position;
  if ((pos === "fixed" || pos === "sticky") && !inFixed) {
    // Fixed on screen: the viewport layer's, read by readView (now, and on its own when it changes);
    // noted even while hidden (a popup), so its showing is the viewport layer's business too.
    if (ctx.layer === rd.doc) { rd.fixed.push(el); return span; }
    inFixed = true;
  }
  if (cs.display === "none" || cs.visibility === "hidden") return span;
  const { layer, oy } = ctx;
  const rect = el.getBoundingClientRect();
  const [r0, c0, r1, c1] = cells(rd, rect, oy);
  if (!top && rect.width >= 2 && rect.height >= 2) {
    // Its background, then its frame.
    const bg = cs.backgroundColor ? rgb(cs.backgroundColor) : null;
    if (bg && r1 >= r0 && c1 >= c0) layer.fill(r0, c0, r1, c1, bg);
    const side = (w: string, st: string): boolean => parseFloat(w) > 0 && st !== "none" && st !== "hidden";
    const sides = { top: side(cs.borderTopWidth, cs.borderTopStyle), right: side(cs.borderRightWidth, cs.borderRightStyle), bottom: side(cs.borderBottomWidth, cs.borderBottomStyle), left: side(cs.borderLeftWidth, cs.borderLeftStyle),
      dashed: [cs.borderTopStyle, cs.borderBottomStyle, cs.borderLeftStyle, cs.borderRightStyle].some((s) => s === "dashed" || s === "dotted") };
    // A box under two rows tall has no room for a top and a bottom line beside its words; under two
    // columns wide, none for its sides.
    if (r1 - r0 < 2) sides.top = sides.bottom = false;
    if (c1 - c0 < 2) sides.left = sides.right = false;
    if (sides.top || sides.right || sides.bottom || sides.left) {
      const col = rgb(sides.top ? cs.borderTopColor : sides.bottom ? cs.borderBottomColor : sides.left ? cs.borderLeftColor : cs.borderRightColor) ?? [58, 70, 62];
      frame(layer, rd.cs, r0, c0, r1, c1, sides, col);
    }
  }
  const fg = rgb(cs.color) ?? [201, 212, 197];
  const bold = parseInt(cs.fontWeight, 10) >= 600;
  const tt = cs.textTransform;
  const seen = (r: number, c: number): void => { if (!span.first) span.first = [r, c]; span.last = [r, c]; };
  for (const n of el.childNodes) {
    if (n.nodeType === 1) {
      const inner = walk(rd, n as Element, ctx, false, inFixed);
      if (inner.first) seen(inner.first[0], inner.first[1]);
      if (inner.last) seen(inner.last[0], inner.last[1]);
      continue;
    }
    if (n.nodeType !== 3 || !range) continue;
    const text = n.nodeValue ?? "";
    if (!/\S/.test(text)) continue;
    // Each character where the browser laid it: collapsed white space has no box and is passed over.
    let i = 0;
    for (const chr of text) {
      const len = chr.length;
      range.setStart(n, i); range.setEnd(n, i + len);
      const rs = range.getClientRects();
      i += len;
      if (!rs.length || rs[0].width < 1) continue;
      const out = [...transform(chr, tt)][0] ?? chr;
      // The character's cell by its centre, not its corner (a character's box is not quite a cell).
      const c = col(rd, rs[0].left + rs[0].width / 2 - rd.cw / 2), r = row(rd, rs[0].top + oy + rs[0].height / 2 - rd.ch / 2);
      if (out !== " " && out !== "\u00a0") layer.glyph(r, c, rd.cs.index(out), fg, bold);
      seen(r, c);
    }
  }
  // ::before stands before the first character, ::after follows the last.
  const { first, last } = span;
  if (first) {
    const b = [...transform(pseudo(el, "::before"), tt)];
    const bc = rgb(getComputedStyle(el, "::before").color) ?? fg;
    b.forEach((chr, j) => { if (chr !== " ") layer.glyph(first![0], first![1] - b.length + j, rd.cs.index(chr), bc, bold); });
  }
  if (last) {
    const a = [...transform(pseudo(el, "::after"), tt)];
    const ac = rgb(getComputedStyle(el, "::after").color) ?? fg;
    a.forEach((chr, j) => { if (chr !== " ") layer.glyph(last![0], last![1] + 1 + j, rd.cs.index(chr), ac, bold); });
    if (rd.cursorAfter && !rd.cursor && layer === rd.doc && el.matches(rd.cursorAfter)) rd.cursor = [last[0], last[1] + 1 + a.length];
  }
  return span;
}

/** The row a y (and the column an x) falls in: the cell holding the point half a cell further on, so
 * a line's centre and the top edge of the box it sits in, 17 px apart, land a row apart whatever the
 * page's odd pixel offsets. */
export const row = (rd: Reader, y: number): number => Math.floor((y + rd.ch / 2) / rd.ch);
export const col = (rd: Reader, x: number): number => Math.floor((x + rd.cw / 2) / rd.cw);

/** The cells a box covers (inclusive): its first row and column by its position, its extent by its own
 * size, so a box 3.1 rows tall is 3 rows wherever it starts. */
export function cells(rd: Reader, rc: DOMRect, oy: number): [number, number, number, number] {
  const r0 = row(rd, rc.top + oy), c0 = col(rd, rc.left);
  return [r0, c0, r0 + Math.max(1, Math.round(rc.height / rd.ch)) - 1, c0 + Math.max(1, Math.round(rc.width / rd.cw)) - 1];
}

/** A cell changed by a mark, with what it held before, so the mark can be undone. */
export type Mark = { i: number; a: number; bg: [number, number, number, number] };

/** Marks the cells of `rects` (viewport coordinates, `oy` the page's scroll) in the document layer as
 * a block in `fill`: the selection, the focused element. A cell with something in it is inverted by
 * the shader; an empty one takes the colour as its background, so the block is solid, as a
 * terminal's is. Returns what was changed, for `unmark`. */
export function mark(rd: Reader, rects: Iterable<DOMRect>, fill: [number, number, number], oy: number): Mark[] {
  const out: Mark[] = [];
  const l = rd.doc;
  for (const rc of rects) {
    if (rc.width < 1 || rc.height < 1) continue;
    const [r0, c0, r1, c1] = cells(rd, rc, oy);
    for (let r = Math.max(0, r0); r <= Math.min(l.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(l.cols - 1, c1); c++) {
      const i = (r * l.cols + c) * 4;
      out.push({ i, a: l.a[i + 2], bg: [l.bg[i], l.bg[i + 1], l.bg[i + 2], l.bg[i + 3]] });
      l.a[i + 2] |= INV | FILL;
      if (!(l.a[i + 2] & HAS_BG)) { l.bg[i] = fill[0]; l.bg[i + 1] = fill[1]; l.bg[i + 2] = fill[2]; l.bg[i + 3] = 255; }
    }
  }
  return out;
}

/** Undoes marks, last first. */
export function unmark(rd: Reader, marks: Mark[]): void {
  const l = rd.doc;
  for (let k = marks.length - 1; k >= 0; k--) {
    const m = marks[k];
    if (m.i + 3 >= l.a.length) continue;
    l.a[m.i + 2] = m.a;
    l.bg[m.i] = m.bg[0]; l.bg[m.i + 1] = m.bg[1]; l.bg[m.i + 2] = m.bg[2]; l.bg[m.i + 3] = m.bg[3];
  }
}

/** The flags for an inverted cell (fg and bg swapped by the shader) and for the block's colour behind
 * an empty one. */
export const INV = 8, FILL = 16;
export { BOLD };
