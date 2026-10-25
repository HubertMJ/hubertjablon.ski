// The ASCII display: the whole page as a character-cell display, drawn by the GPU. The page is laid
// out as usual, unseen, and read into cells (read.ts) whenever its layout changes: every character
// where the browser put it, borders as box-drawn frames, backgrounds as cell backgrounds; the
// diagrams write their grids into the same cells (grid), lit nodes and packets as light that the
// shader turns into glyphs by brightness (screen.ts, shaders.ts). The cells are composed, one glyph
// each and nothing else, into STRIPS: canvases in the page's own flow, each a slice of the page's
// height, drawn once by one offscreen WebGL2 context and handed over as bitmaps. The browser then
// scrolls them as it scrolls anything, with no work of ours: a scroll costs no draw, no upload, no
// read. A strip is drawn again only when the page changed under it. What moves (a diagram's packets
// and lit boxes, the cursor) is not in the strips at all: an fx program draws those cells from
// uniforms into a clear canvas over the drawing's place, so a tick costs one small draw and no upload.
// What stays on screen (the header, a popup, a toast) is the viewport layer, composed into one
// small overlay canvas, clear elsewhere, drawn again only when it changes. The DOM under it all keeps
// the links, the focus (shown as an inverted block in the strips), the selection and the screen reader.
//
// Loaded by import() from ../index.ts only when the mode turns on. mountGl returns null where WebGL2
// or OffscreenCanvas are not there and the mode keeps its CSS look. With prefers-reduced-motion
// nothing of its own moves (no cursor); drawing happens only when something changed, at 30 times a
// second at most, never while the tab is hidden, at a capped device pixel ratio.

import type { Grid, Over } from "../grid";
import { CANDIDATES, CELL as CELL_PX, chooseRamp, due, fontPx, pickDpr } from "./ramp";
import { type Mark, type Reader, cells, mark, read, readView, unmark } from "./read";
import { Charset, Layer, TEXT, rgb, tone as toneOf } from "./screen";

/** tone(), remembered per class and character: a drawing's tick asks the same few hundred times. */
const tones = new Map<string, ReturnType<typeof toneOf>>();
const tone = (cls: string, ch: string): ReturnType<typeof toneOf> => {
  const key = `${cls}\u0000${ch}`;
  let t = tones.get(key);
  if (!t) { t = toneOf(cls, ch); tones.set(key, t); }
  return t;
};
import { COMPOSE, FIELD_FRAG, FX_FRAG, FX_MAX, FX_VERT, VERT } from "./shaders";

export interface Display {
  destroy(): void;
  /** A diagram's grid (and its frame's overlay), drawn where its <pre> is laid out. */
  grid(pre: HTMLElement, g: Grid, over?: Over): void;
  /** The font size, in px, at which LabMono's advance is one cell: the page's text is set in it. */
  fontPx: number;
}

const FPS = 30;
/** A strip's height in CSS px: a slice of the page the GPU draws in one go (and again, whole, when a
 * cell in it changes: a strip is handed over as one bitmap, so it is kept small). */
const STRIP = 256;
const RAMP_N = 14;
const ATLAS_COLS = 32;
const BG: [number, number, number] = [0x07 / 255, 0x09 / 255, 0x0a / 255];
/** The field's dots at full breath: the dim green at an eighth of its strength over the black. */
const FIELD: [number, number, number] = [0x16 / 255, 0x22 / 255, 0x1a / 255];
/** What the display draws itself (the diagrams), or what is not to be seen. */
const SKIP = "canvas, .ascii-strips, .ascii-dg, .ascii-dg-fx, .ascii-src, .ascii-bg, .ascii-said, .np-slot, script, style, template";
const SEED = [...` !"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_\`abcdefghijklmnopqrstuvwxyz{|}~`,
  ..."─│┌┐└┘├┤┬┴┼╭╮╰╯┄┆═║╔╗╚╝▶◀▲▼■□▓▒░█·…–—×⇄→←↑↓≠≈°", ..."ąćęłńóśźżĄĆĘŁŃÓŚŹŻ"];

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

function program(gl: WebGL2RenderingContext, fs: string, uniforms: string[], vs = VERT): Prog | null {
  const sh = (type: number, src: string): WebGLShader | null => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
    // A shader this GPU will not take: said once, so the fallback is explained, not silent.
    console.warn("ascii display: shader", gl.getShaderInfoLog(s));
    return null;
  };
  const v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs);
  const p = gl.createProgram();
  if (!v || !f || !p) return null;
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn("ascii display: program", gl.getProgramInfoLog(p)); return null; }
  return { p, u: Object.fromEntries(uniforms.map((n) => [n, gl.getUniformLocation(p, n)])) };
}

function texture(gl: WebGL2RenderingContext, filter: number): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** The atlas: the ramp glyphs, then every character the page has used so far, regular in the top
 * half and bold in the bottom, drawn in LabMono at the cell's device size. The ramp's ink is
 * measured on the drawing, so the shader evens the steps between its glyphs. */
function atlas(cs: Charset, cw: number, ch: number, px: number, ramp: string[]): { image: ImageData; rows: number } | null {
  // The ramp has RAMP_N slots whatever its length (the characters' indices begin after them).
  const chars = [" ", ...ramp, ...Array<string>(Math.max(0, RAMP_N - ramp.length)).fill(" "), ...cs.chars];
  const rows = Math.ceil(chars.length / ATLAS_COLS);
  const c = document.createElement("canvas");
  c.width = cw * ATLAS_COLS; c.height = ch * rows * 2;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return null;
  x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff";
  for (const [half, weight] of [[0, 400], [rows, 700]] as const) {
    x.font = `${weight} ${px}px LabMono, ui-monospace, monospace`;
    chars.forEach((chr, i) => {
      // The full block fills its cell to the edge: a banner's rows join with no seam.
      const gx = (i % ATLAS_COLS) * cw, gy = (half + Math.floor(i / ATLAS_COLS)) * ch;
      if (chr === "█") { x.fillRect(gx, gy, cw, ch); return; }
      // Clipped to its cell: a descender or a wide glyph must not bleed into its neighbours' cells.
      x.save(); x.beginPath(); x.rect(gx, gy, cw, ch); x.clip();
      x.fillText(chr, gx + cw / 2, gy + ch / 2 + px * 0.04);
      x.restore();
    });
  }
  cs.dirty = false;
  return { image: x.getImageData(0, 0, c.width, c.height), rows };
}

/** The ramp: RAMP_N of the candidate glyphs, evenly spaced by the ink each puts in a cell, and the
 * font size at which LabMono's advance is one cell (both measured, not assumed). */
function measure(cw: number, ch: number): { ramp: string[]; ink: number[]; px: number } | null {
  const mc = document.createElement("canvas");
  mc.width = cw; mc.height = ch;
  const mx = mc.getContext("2d", { willReadFrequently: true });
  if (!mx) return null;
  // The font size at which a hundred characters of the page's own text are exactly a hundred cells
  // wide, measured at that size (a renderer may round advances to whole pixels at one size and not
  // another; a canvas rounds a single glyph's, which over a long line would put glyphs a cell off).
  const ruler = document.createElement("span");
  ruler.textContent = "0".repeat(100);
  ruler.setAttribute("aria-hidden", "true");
  ruler.style.setProperty("position", "absolute");
  ruler.style.setProperty("visibility", "hidden");
  ruler.style.setProperty("white-space", "nowrap");
  let px = fontPx(0.60205); // LabMono's advance, 1233/2048 em
  document.body.append(ruler);
  for (let i = 0; i < 3; i++) {
    ruler.style.setProperty("font", `${px.toFixed(4)}px LabMono, ui-monospace, monospace`);
    const cw = ruler.getBoundingClientRect().width / 100;
    if (!(cw > 1) || Math.abs(cw - CELL_PX.w) < 0.005) break;
    px *= CELL_PX.w / cw;
  }
  ruler.remove();
  const dpx = (px * cw) / CELL_PX.w;
  mx.font = `${dpx}px LabMono, ui-monospace, monospace`; mx.textAlign = "center"; mx.textBaseline = "middle"; mx.fillStyle = "#fff";
  const cover = (chr: string): number => {
    mx.clearRect(0, 0, cw, ch);
    mx.fillText(chr, cw / 2, ch / 2 + dpx * 0.04);
    const d = mx.getImageData(0, 0, cw, ch).data;
    let s = 0;
    for (let i = 3; i < d.length; i += 4) s += d[i];
    return s / (255 * cw * ch);
  };
  const ramp = chooseRamp(CANDIDATES.map((c) => [c, cover(c)]), RAMP_N);
  return { ramp: ramp.map(([c]) => c), ink: ramp.map(([, v]) => v), px };
}

/** Mounts the display over the page; null where it cannot run, and nothing is left behind then. */
export function mountGl(opts: { still: boolean }): Display | null {
  const root = document.documentElement;
  // The one GL context draws offscreen; what it drew goes to the strips and the overlay as bitmaps.
  if (typeof OffscreenCanvas === "undefined") return null;
  const glCanvas = new OffscreenCanvas(1, 1);
  const gl = glCanvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) return null;
  const overlay = document.createElement("canvas");
  overlay.className = "ascii-screen";
  overlay.setAttribute("aria-hidden", "true");
  const overlayCtx = overlay.getContext("bitmaprenderer");
  if (!overlayCtx) return null;
  const prog = program(gl, COMPOSE, ["uDocA", "uDocFg", "uDocBg", "uViewA", "uViewFg", "uViewBg", "uAtlas", "uCell", "uHeight", "uScroll", "uAtlasCols", "uBoldRow", "uAtlasRows", "uRampN", "uInk", "uBg", "uOverlay"]);
  const fieldProg = program(gl, FIELD_FRAG, ["uAtlas", "uCell", "uHeight", "uTime", "uGlyphs", "uAtlasCols", "uAtlasRows", "uBg", "uCol"]);
  const fxProg = program(gl, FX_FRAG, ["uFx", "uCell", "uSize", "uAtlas", "uAtlasCols", "uBoldRow", "uAtlasRows", "uRampN", "uInk", "uBg"], FX_VERT);
  if (!prog || !fxProg || !fieldProg) return null;
  gl.bindVertexArray(gl.createVertexArray());
  const tex = { docA: texture(gl, gl.NEAREST), docFg: texture(gl, gl.NEAREST), docBg: texture(gl, gl.NEAREST), viewA: texture(gl, gl.NEAREST), viewFg: texture(gl, gl.NEAREST), viewBg: texture(gl, gl.NEAREST), atlas: texture(gl, gl.LINEAR), none: texture(gl, gl.NEAREST) };
  gl.bindTexture(gl.TEXTURE_2D, tex.none);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  let dpr = pickDpr(devicePixelRatio), cols = 0, rows = 0, cssW = 0, cssH = 0, ramp: string[] = [], ink: number[] = [], px = fontPx(0), atlasRows = 1;
  const cs = new Charset(1 + RAMP_N);
  // The characters a page is likely to use, in the atlas from the start: a new one later means the
  // atlas is drawn and uploaded again, a long task on a slow phone, so that should be rare.
  for (const ch of SEED) cs.index(ch);
  const doc = new Layer(1, 1), view = new Layer(1, 1);
  const rd: Reader = { cs, cw: CELL_PX.w, ch: CELL_PX.h, doc, view, skip: (el) => el.matches(SKIP), fixed: [], cursorAfter: ".hero__lead, main h1", cursor: null };
  // The diagrams: the drawing itself is in the document layer (drawn when it is new); what moves
  // over it each tick is drawn by the fx program into a clear canvas over the drawing's place, from
  // uniforms: a tick costs no texture upload and no strip, only that one small draw.
  const grids = new Map<HTMLElement, { g: Grid; /** The drawing the document layer holds, until a new one. */ drawn: Grid | null; over?: Over; canvas: HTMLCanvasElement; ctx: ImageBitmapRenderingContext; cells: Float32Array; n: number }>();
  const fxCells = new Float32Array(FX_MAX * 4);
  // The strips: canvases down the page, each STRIP px tall, in a layer over the page, each taking
  // the GL canvas's drawing as a bitmap (no copy: the buffer itself moves over); and for each, the
  // document rows in it that changed since it was last drawn.
  const strips: { canvas: HTMLCanvasElement; ctx: ImageBitmapRenderingContext }[] = [];
  const stripsEl = document.createElement("div");
  stripsEl.className = "ascii-strips";
  stripsEl.setAttribute("aria-hidden", "true");
  const dirtyStrips = new Map<number, [number, number]>();
  let docDirty = true, viewDirty = true, atlasDirty = true, viewUp = true, allStrips = true;
  /** The rows of the document layer to upload again: [first, last], or none. */
  let docUp: [number, number] | null = [0, Infinity];
  const changed = (r0: number, r1: number): void => { docUp = docUp ? [Math.min(docUp[0], r0), Math.max(docUp[1], r1)] : [r0, r1]; touch(r0, r1); };
  let raf = 0, last = -1e9, frames = 0, lost = false, cursorOn = true, cursorT = 0, msSum = 0, msN = 0, resizeT = 0;
  let marks: Mark[] = [];
  // The quiet field behind the page (FIELD_FRAG): a fixed canvas under the strips, drawn from the
  // time alone (no upload) at 15 frames a second on a desktop, 8 on a phone, not while the page
  // scrolls (it resumes half a second after), not with reduced motion (one still frame), not
  // while the tab is hidden (the loop stops).
  const fieldCanvas = document.createElement("canvas");
  fieldCanvas.className = "ascii-field";
  const fieldCtx = fieldCanvas.getContext("bitmaprenderer");
  const FIELD_MS = matchMedia("(pointer: coarse)").matches ? 1000 / 8 : 1000 / 15, SCROLL_REST_MS = 500;
  let fieldT = -1e9, scrollT = -1e9, lastScroll = -1, fieldFrames = 0, fieldStill = false;

  const remeasure = (): void => {
    const m = measure(CELL_PX.w * dpr, CELL_PX.h * dpr);
    if (!m) return;
    ramp = m.ramp; ink = m.ink; px = m.px;
    display.fontPx = px;
    // The page's text in the mode is set to the same cell: this font size puts LabMono's advance at
    // exactly one cell, measured on this machine.
    root.style.setProperty("--ascii-font", `${px.toFixed(3)}px`);
    atlasDirty = true;
  };
  const uploadAtlas = (): void => {
    const a = atlas(cs, CELL_PX.w * dpr, CELL_PX.h * dpr, (px * CELL_PX.w * dpr) / CELL_PX.w, ramp);
    if (!a) return;
    atlasRows = a.rows;
    gl.bindTexture(gl.TEXTURE_2D, tex.atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a.image);
    atlasDirty = false;
    allStrips = true;
  };
  const upload = (t: WebGLTexture, l: Layer, data: Uint8Array): void => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, l.cols, l.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  };
  /** Rows r0..r1 of a layer's texture, in place (a diagram's tick changes a few dozen rows of hundreds). */
  const uploadRows = (t: WebGLTexture, l: Layer, data: Uint8Array, r0: number, r1: number): void => {
    r0 = Math.max(0, r0); r1 = Math.min(l.rows - 1, r1);
    if (r1 < r0) return;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r0, l.cols, r1 - r0 + 1, gl.RGBA, gl.UNSIGNED_BYTE, data.subarray(r0 * l.cols * 4, (r1 + 1) * l.cols * 4));
  };
  /** The rows r0..r1 of the document: the strips they fall in draw those rows again. */
  const touch = (r0: number, r1: number): void => {
    r1 = Math.max(r0, r1);
    for (let i = Math.max(0, Math.floor((r0 * CELL_PX.h) / STRIP)); i <= Math.floor((r1 * CELL_PX.h) / STRIP); i++) {
      const was = dirtyStrips.get(i);
      dirtyStrips.set(i, was ? [Math.min(was[0], r0), Math.max(was[1], r1)] : [r0, r1]);
    }
  };

  /** The grid from the overlay's own box (100lvh: a phone's address bar coming and going does not resize it). */
  const size = (): boolean => {
    const r = overlay.getBoundingClientRect();
    const d = pickDpr(devicePixelRatio);
    // Whole columns: a last part of a column is left to the background rather than drawn wider than the screen.
    const c = Math.floor(r.width / CELL_PX.w), w = Math.ceil(r.height / CELL_PX.h);
    if (c === cols && w === rows && d === dpr && cssH === r.height) return false;
    const relayout = c !== cols || d !== dpr;
    cols = c; rows = w; cssW = r.width; cssH = r.height;
    if (d !== dpr) { dpr = d; remeasure(); }
    overlay.width = Math.round(r.width * dpr);
    overlay.height = Math.round(r.height * dpr);
    glCanvas.width = Math.round(cols * CELL_PX.w * dpr);
    glCanvas.height = Math.round(STRIP * dpr);
    viewDirty = true;
    fieldStill = false; fieldT = -1e9;
    if (relayout) docDirty = true;
    return relayout;
  };

  /** The strips, as many as the page is tall, each where its slice of the page is. */
  const layStrips = (height: number): void => {
    const n = Math.max(1, Math.ceil(height / STRIP));
    stripsEl.style.setProperty("height", `${height}px`);
    while (strips.length > n) strips.pop()!.canvas.remove();
    while (strips.length < n) {
      const c = document.createElement("canvas");
      c.className = "ascii-strip";
      c.style.setProperty("top", `${strips.length * STRIP}px`);
      const ctx = c.getContext("bitmaprenderer");
      if (!ctx) break;
      stripsEl.append(c);
      strips.push({ canvas: c, ctx });
    }
    const sw = Math.round(cols * CELL_PX.w * dpr), sh = Math.round(STRIP * dpr);
    for (const { canvas: c } of strips) { if (c.width !== sw || c.height !== sh) { c.width = sw; c.height = sh; } c.style.setProperty("width", `${cols * CELL_PX.w}px`); c.style.setProperty("height", `${STRIP}px`); }
  };

  /** The page read into the document layer, then the diagrams drawn back over their places. */
  const rebuildDoc = (): void => {
    const height = Math.max(root.scrollHeight, cssH);
    const docRows = Math.ceil(height / CELL_PX.h) + 1;
    doc.resize(cols, docRows);
    const t0 = performance.now();
    read(rd, document.body);
    overlay.dataset.read = (performance.now() - t0).toFixed(1);
    overlay.dataset.reads = String(Number(overlay.dataset.reads ?? 0) + 1);
    overlay.dataset.readLog = `${overlay.dataset.readLog ?? ""} ${Math.round(t0)}:${overlay.dataset.why ?? "start"}`.slice(-400);
    for (const [pre, g] of grids) if (pre.isConnected) { drawGrid(pre, g.g); g.drawn = g.g; placeFx(pre, g.canvas); }
    placeCursor();
    marks = [];
    layStrips(height);
    docDirty = false;
    viewDirty = true;
    docUp = [0, Infinity];
    allStrips = true;
  };
  /** The viewport layer: the fixed and sticky elements; and in the document layer the marks of the
   * selection and the focus (where they are on the page, so a scroll moves them with it). */
  const rebuildView = (): void => {
    view.resize(cols, rows);
    readView(rd);
    if (marks.length) { const r0 = Math.floor(marks[0].i / 4 / cols), r1 = Math.floor(marks[marks.length - 1].i / 4 / cols); unmark(rd, marks); changed(r0, r1); }
    marks = [];
    const sel = getSelection();
    if (sel && !sel.isCollapsed) for (let i = 0; i < sel.rangeCount; i++) marks.push(...mark(rd, sel.getRangeAt(i).getClientRects(), TEXT, scrollY));
    const f = document.activeElement;
    if (f && f !== document.body && f.matches(":focus-visible")) marks.push(...mark(rd, f.getClientRects(), rgb(getComputedStyle(f).color) ?? TEXT, scrollY));
    if (marks.length) changed(Math.floor(marks[0].i / 4 / cols), Math.floor(marks[marks.length - 1].i / 4 / cols));
    viewDirty = false;
    viewUp = true;
  };
  /** The cursor's canvas: one cell, at the cursor's place in the page. */
  const cursorCanvas = document.createElement("canvas");
  cursorCanvas.className = "ascii-fx";
  const cursorCtx = cursorCanvas.getContext("bitmaprenderer");
  const placeCursor = (): void => {
    if (!rd.cursor || opts.still || !cursorCtx) { cursorCanvas.remove(); return; }
    if (!cursorCanvas.isConnected) stripsEl.append(cursorCanvas);
    cursorCanvas.style.setProperty("left", `${rd.cursor[1] * CELL_PX.w}px`);
    cursorCanvas.style.setProperty("top", `${rd.cursor[0] * CELL_PX.h}px`);
    cursorCanvas.style.setProperty("width", `${CELL_PX.w}px`);
    cursorCanvas.style.setProperty("height", `${CELL_PX.h}px`);
    cursorCanvas.width = Math.round(CELL_PX.w * dpr); cursorCanvas.height = Math.round(CELL_PX.h * dpr);
    drawCursor();
  };
  const drawCursor = (): void => {
    if (!cursorCtx || !cursorCanvas.isConnected) return;
    const w = cursorCanvas.width, h = cursorCanvas.height;
    if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (cursorOn) {
      gl.useProgram(fxProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex.atlas);
      gl.uniform1i(fxProg.u.uAtlas, 0);
      gl.uniform2f(fxProg.u.uCell, w, h);
      gl.uniform2f(fxProg.u.uSize, w, h);
      gl.uniform1i(fxProg.u.uAtlasCols, ATLAS_COLS);
      gl.uniform1i(fxProg.u.uBoldRow, atlasRows);
      gl.uniform1f(fxProg.u.uAtlasRows, atlasRows * 2);
      gl.uniform1i(fxProg.u.uRampN, ramp.length);
      gl.uniform1fv(fxProg.u.uInk, Float32Array.from({ length: 24 }, (_, i) => ink[i] ?? 1));
      gl.uniform3fv(fxProg.u.uBg, BG);
      fxCells.fill(0);
      fxCell(fxCells, 0, 0, 0, cs.index("█"), false, 0, TEXT);
      gl.uniform4fv(fxProg.u.uFx, fxCells);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);
    }
    cursorCtx.transferFromImageBitmap(glCanvas.transferToImageBitmap());
    frames++;
  };

  /** The drawing itself into the document layer, where its <pre> is laid out. */
  const drawGrid = (pre: HTMLElement, g: Grid): void => {
    const rect = pre.getBoundingClientRect();
    if (!rect.width) return;
    const [r0, c0] = cells(rd, rect, scrollY);
    doc.erase(r0, c0, r0 + g.rows - 1, c0 + g.w - 1);
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.w; c++) {
      const ch = g.get(r, c), k = g.cls(r, c);
      if (ch === " ") continue;
      const t = tone(k, ch);
      if (t.bg) doc.fill(r0 + r, c0 + c, r0 + r, c0 + c, t.bg);
      if (t.lum > 0) doc.light(r0 + r, c0 + c, t.lum, t.fg);
      else doc.glyph(r0 + r, c0 + c, cs.index(ch), t.fg, t.bold);
    }
    changed(r0, r0 + g.rows - 1);
  };
  /** The fx canvas over a drawing: at the drawing's place in the page, its size. */
  const placeFx = (pre: HTMLElement, canvas: HTMLCanvasElement): void => {
    const rect = pre.getBoundingClientRect();
    const [r0, c0] = cells(rd, rect, scrollY);
    const g = grids.get(pre)?.g;
    const w = (g?.w ?? 0) * CELL_PX.w, h = (g?.rows ?? 0) * CELL_PX.h;
    canvas.style.setProperty("left", `${c0 * CELL_PX.w}px`);
    canvas.style.setProperty("top", `${r0 * CELL_PX.h}px`);
    canvas.style.setProperty("width", `${w}px`);
    canvas.style.setProperty("height", `${h}px`);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  };
  /** A cell for the fx program: column, row, glyph (or a light) with its weight, its colour. */
  const fxCell = (out: Float32Array, i: number, c: number, r: number, glyph: number, bold: boolean, lum: number, fg: [number, number, number]): void => {
    out[i * 4] = c; out[i * 4 + 1] = r;
    out[i * 4 + 2] = glyph * 512 + (bold ? 256 : 0) + Math.round(Math.max(0, Math.min(1, lum)) * 255);
    out[i * 4 + 3] = fg[0] * 65536 + fg[1] * 256 + fg[2];
  };
  /** What moves over a drawing this tick (its frame's overlay), drawn into its fx canvas. */
  const drawFx = (pre: HTMLElement, g: Grid, over: Over | undefined): void => {
    const e = grids.get(pre);
    if (!e) return;
    let n = 0;
    const need = over?.size ?? 0;
    if (e.cells.length < need * 4) e.cells = new Float32Array(need * 4);
    for (const [i, [chOver, k]] of over ?? []) {
      const r = Math.floor(i / g.w), c = i - r * g.w;
      const ch = chOver ?? g.get(r, c);
      if (ch === " " && !/\b(fill|inv)\b/.test(k)) continue;
      const t = tone(k, ch);
      if (t.lum > 0) fxCell(e.cells, n++, c, r, 0, false, t.lum, t.fg);
      else if (ch !== " ") fxCell(e.cells, n++, c, r, cs.index(ch), t.bold, 0, t.fg);
    }
    e.n = n;
    if (cs.dirty) uploadAtlas();
    const w = e.canvas.width, h = e.canvas.height;
    if (!w || !h) return;
    if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (n) {
      gl.useProgram(fxProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex.atlas);
      gl.uniform1i(fxProg.u.uAtlas, 0);
      gl.uniform2f(fxProg.u.uCell, CELL_PX.w * dpr, CELL_PX.h * dpr);
      gl.uniform2f(fxProg.u.uSize, w, h);
      gl.uniform1i(fxProg.u.uAtlasCols, ATLAS_COLS);
      gl.uniform1i(fxProg.u.uBoldRow, atlasRows);
      gl.uniform1f(fxProg.u.uAtlasRows, atlasRows * 2);
      gl.uniform1i(fxProg.u.uRampN, ramp.length);
      gl.uniform1fv(fxProg.u.uInk, Float32Array.from({ length: 24 }, (_, i) => ink[i] ?? 1));
      gl.uniform3fv(fxProg.u.uBg, BG);
      for (let at = 0; at < n; at += FX_MAX) {
        const count = Math.min(FX_MAX, n - at);
        fxCells.fill(0);
        fxCells.set(e.cells.subarray(at * 4, (at + count) * 4));
        gl.uniform4fv(fxProg.u.uFx, fxCells);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      }
    }
    e.ctx.transferFromImageBitmap(glCanvas.transferToImageBitmap());
    frames++;
  };

  /** One pass of the program over the GL canvas: a strip of the page, or the overlay. */
  const pass = (scrollPx: number, heightPx: number, isOverlay: boolean): void => {
    // The GL canvas is the target's size: a strip's, or the overlay's (the viewport's).
    const w = isOverlay ? overlay.width : Math.round(cols * CELL_PX.w * dpr);
    if (glCanvas.width !== w || glCanvas.height !== heightPx) { glCanvas.width = w; glCanvas.height = heightPx; }
    gl.viewport(0, 0, w, heightPx);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog.p);
    const docT = isOverlay ? [tex.none, tex.none, tex.none] : [tex.docA, tex.docFg, tex.docBg];
    const viewT = isOverlay ? [tex.viewA, tex.viewFg, tex.viewBg] : [tex.none, tex.none, tex.none];
    [...docT, ...viewT, tex.atlas].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform1i(prog.u.uDocA, 0); gl.uniform1i(prog.u.uDocFg, 1); gl.uniform1i(prog.u.uDocBg, 2);
    gl.uniform1i(prog.u.uViewA, 3); gl.uniform1i(prog.u.uViewFg, 4); gl.uniform1i(prog.u.uViewBg, 5);
    gl.uniform1i(prog.u.uAtlas, 6);
    gl.uniform2f(prog.u.uCell, CELL_PX.w * dpr, CELL_PX.h * dpr);
    gl.uniform1f(prog.u.uHeight, heightPx);
    gl.uniform1f(prog.u.uScroll, scrollPx);
    gl.uniform1i(prog.u.uAtlasCols, ATLAS_COLS);
    gl.uniform1i(prog.u.uBoldRow, atlasRows);
    gl.uniform1f(prog.u.uAtlasRows, atlasRows * 2);
    gl.uniform1i(prog.u.uRampN, ramp.length);
    gl.uniform1fv(prog.u.uInk, Float32Array.from({ length: 24 }, (_, i) => ink[i] ?? 1));
    gl.uniform3fv(prog.u.uBg, BG);
    gl.uniform1f(prog.u.uOverlay, isOverlay ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  /** The field, one frame, at time t (seconds). */
  const drawField = (t: number): void => {
    if (!fieldCtx) return;
    const w = overlay.width, h = overlay.height;
    if (!w || !h) return;
    if (fieldCanvas.width !== w || fieldCanvas.height !== h) { fieldCanvas.width = w; fieldCanvas.height = h; }
    if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.useProgram(fieldProg.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex.atlas);
    gl.uniform1i(fieldProg.u.uAtlas, 0);
    gl.uniform2f(fieldProg.u.uCell, CELL_PX.w * dpr, CELL_PX.h * dpr);
    gl.uniform1f(fieldProg.u.uHeight, h);
    gl.uniform1f(fieldProg.u.uTime, t);
    gl.uniform2f(fieldProg.u.uGlyphs, cs.index("·"), cs.index(":"));
    gl.uniform1i(fieldProg.u.uAtlasCols, ATLAS_COLS);
    gl.uniform1f(fieldProg.u.uAtlasRows, atlasRows * 2);
    gl.uniform3fv(fieldProg.u.uBg, BG);
    gl.uniform3fv(fieldProg.u.uCol, FIELD);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    fieldCtx.transferFromImageBitmap(glCanvas.transferToImageBitmap());
    fieldFrames++;
    overlay.dataset.fieldFrames = String(fieldFrames);
  };

  const draw = (now: number): void => {
    const start = performance.now();
    size();
    if (atlasDirty || cs.dirty) uploadAtlas();
    if (docDirty) rebuildDoc();
    if (cs.dirty) uploadAtlas();
    if (viewDirty) rebuildView();
    // The cursor, where the hero's words end: a block that blinks, as a terminal's does, while its
    // row is on screen (off it, nothing is drawn for it): one fx cell of its own, not the page's.
    const cursorY = rd.cursor ? rd.cursor[0] * CELL_PX.h - scrollY : -1;
    if (rd.cursor && !opts.still && now - cursorT > 530 && cursorY > -CELL_PX.h && cursorY < cssH) {
      cursorT = now; cursorOn = !cursorOn;
      drawCursor();
    }
    // The field breathes while the page is not scrolling; still, it is drawn once.
    if (scrollY !== lastScroll) { lastScroll = scrollY; scrollT = now; }
    if (opts.still) { if (!fieldStill) { drawField(0); fieldStill = true; } }
    else if (now - scrollT > SCROLL_REST_MS && now - fieldT >= FIELD_MS - 2) { fieldT = now; drawField(now / 1000); }
    if (!docUp && !viewUp && !dirtyStrips.size && !allStrips) return;
    // Only what changed goes up again: the document layer's changed rows, or the viewport layer.
    if (docUp) {
      if (docUp[1] === Infinity) { upload(tex.docA, doc, doc.a); upload(tex.docFg, doc, doc.fg); upload(tex.docBg, doc, doc.bg); }
      else { uploadRows(tex.docA, doc, doc.a, docUp[0], docUp[1]); uploadRows(tex.docFg, doc, doc.fg, docUp[0], docUp[1]); uploadRows(tex.docBg, doc, doc.bg, docUp[0], docUp[1]); }
      docUp = null;
    }
    if (viewUp) { upload(tex.viewA, view, view.a); upload(tex.viewFg, view, view.fg); upload(tex.viewBg, view, view.bg); viewUp = false; overlayDirty = true; }
    // The strips whose cells changed, each drawn whole in one pass and handed over as a bitmap; the
    // overlay when what is fixed on screen changed.
    const sh = Math.round(STRIP * dpr);
    const todo = allStrips ? strips.map((_, i) => i) : [...dirtyStrips.keys()].filter((i) => i < strips.length);
    for (const i of todo) {
      pass(i * STRIP * dpr, sh, false);
      strips[i].ctx.transferFromImageBitmap(glCanvas.transferToImageBitmap());
      frames++;
    }
    dirtyStrips.clear();
    allStrips = false;
    if (overlayDirty) {
      pass(0, overlay.height, true);
      overlayCtx.transferFromImageBitmap(glCanvas.transferToImageBitmap());
      overlayDirty = false;
      frames++;
    }
    // What the frame cost the main thread, for the tests and a profiler: the count of passes drawn
    // and the mean of the last frames, in data attributes.
    msSum += performance.now() - start; msN++;
    if (msN >= 10) { overlay.dataset.ms = (msSum / msN).toFixed(2); msSum = 0; msN = 0; }
    overlay.dataset.frames = String(frames);
  };
  let overlayDirty = true;

  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    if (lost || !due(now, last, FPS)) return;
    last = now;
    draw(now);
  };
  const start = (): void => { if (!raf && !document.hidden) raf = requestAnimationFrame(loop); };
  const stop = (): void => { cancelAnimationFrame(raf); raf = 0; };

  const onVisible = (): void => { if (document.hidden) stop(); else start(); };
  // The page is read again when the display's grid changed (a new width); a change of height alone (a
  // phone's address bar coming and going as the page scrolls) is not a new layout.
  const onResize = (): void => { clearTimeout(resizeT); resizeT = window.setTimeout(() => { if (size()) docDirty = true; }, 80); };
  const onView = (): void => { viewDirty = true; };
  // A touch drag moves a collapsed caret about and reports a selection change at every move: only a
  // selection that is or was something is one.
  let hadSelection = false;
  const onSelection = (): void => {
    const sel = getSelection();
    const has = !!sel && !sel.isCollapsed;
    if (has || hadSelection) viewDirty = true;
    hadSelection = has;
  };
  const onLost = (e: Event): void => { e.preventDefault(); lost = true; stop(); overlay.dataset.state = "lost"; };
  // The page changing under the display: read again. A drawing's own layers change as it draws
  // (ignored: the display draws them itself); a fixed element changing (a popup typing in) needs
  // only the viewport layer; the display's own canvases are its own business.
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      const t = m.target instanceof Element ? m.target : m.target.parentElement;
      if (!t || t === overlay || t === stripsEl || t.closest(".ascii-strips, canvas")) continue;
      // The display's own canvases coming and going is not the page changing.
      if (m.type === "childList" && [...m.addedNodes, ...m.removedNodes].every((n) => n === overlay || n === stripsEl)) continue;
      // An attribute set to what it already was changes nothing.
      if (m.type === "attributes" && m.attributeName && t.getAttribute(m.attributeName) === m.oldValue) continue;
      // A drawing's own layers change as it draws, and its wrapper's font is the cell's: not the page.
      if (t.closest(".ascii-dg-wrap") && (m.type !== "attributes" || m.attributeName === "style")) continue;
      if (rd.fixed.some((f) => f === t || f.contains(t))) { viewDirty = true; continue; }
      docDirty = true;
      // What asked for the page to be read again, for a profile.
      overlay.dataset.why = `${m.type}:${t.tagName}.${t.className}${m.attributeName ? `[${m.attributeName}]` : ""}`;
      return;
    }
  });

  const display: Display = {
    fontPx: px,
    grid(pre, g, over) {
      let e = grids.get(pre);
      if (!e) {
        const canvas = document.createElement("canvas");
        canvas.className = "ascii-fx";
        const ctx = canvas.getContext("bitmaprenderer");
        if (!ctx) return;
        stripsEl.append(canvas);
        e = { g, drawn: null, over, canvas, ctx, cells: new Float32Array(0), n: 0 };
        grids.set(pre, e);
      }
      const fresh = e.drawn !== g;
      e.g = g;
      // A new drawing goes into the page (its strips drawn again); what moves over it is the fx
      // canvas's alone, drawn again only while something is over it.
      if (fresh && !docDirty) { drawGrid(pre, g); e.drawn = g; placeFx(pre, e.canvas); }
      if (!fresh && !e.over?.size && !over?.size) { e.over = over; return; }
      e.over = over;
      if (!docDirty) drawFx(pre, g, over);
      // The diagrams' ticks drawn, for the tests (what a tick may cost is bounded per tick).
      overlay.dataset.ticks = String(Number(overlay.dataset.ticks ?? 0) + 1);
    },
    destroy() {
      stop();
      mo.disconnect();
      clearTimeout(resizeT);
      document.removeEventListener("visibilitychange", onVisible);
      removeEventListener("resize", onResize);
      document.removeEventListener("selectionchange", onSelection);
      document.removeEventListener("focusin", onView);
      document.removeEventListener("focusout", onView);
      glCanvas.removeEventListener("webglcontextlost", onLost);
      root.style.removeProperty("--ascii-font");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      overlay.remove();
      stripsEl.remove();
    },
  };

  // The document layer's glyphs as text, a region of cells (a light reads as ░, nothing as a space),
  // for the tests to check that what the page says stays said.
  Object.defineProperty(overlay, "asciiText", { value: (r0: number, c0: number, nrows: number, ncols: number): string[] => {
    const out: string[] = [];
    for (let r = r0; r < r0 + nrows; r++) {
      let line = "";
      for (let c = c0; c < c0 + ncols; c++) { const g = doc.glyphAt(r, c); line += g >= cs.first ? cs.chars[g - cs.first] : g > 0 ? "░" : doc.lightAt(r, c) > 0 ? "░" : " "; }
      out.push(line);
    }
    return out;
  } });
  stripsEl.prepend(fieldCanvas);
  document.body.prepend(stripsEl, overlay);
  overlay.dataset.state = opts.still ? "still" : "live";
  remeasure();
  size();
  draw(performance.now());
  // LabMono may still be on its way: measured and read again in it when it lands.
  document.fonts?.load(`${px}px LabMono`).then(() => { if (!lost && overlay.isConnected) { remeasure(); docDirty = true; } }, () => undefined);
  start();
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: ["class", "hidden", "style", "data-state", "data-open", "data-on", "aria-expanded", "open"] });
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("resize", onResize);
  document.addEventListener("selectionchange", onSelection);
  document.addEventListener("focusin", onView);
  document.addEventListener("focusout", onView);
  glCanvas.addEventListener("webglcontextlost", onLost);
  void cssW;
  return display;
}
