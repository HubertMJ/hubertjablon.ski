// The ASCII display: the whole viewport as a character-cell display, drawn by the GPU. A fixed canvas
// over the page, divided into cells the size of the mode's characters (ramp.ts, CELL); the page
// itself is laid out as usual underneath, unseen, and read into cells (read.ts) whenever its layout
// changes: every character where the browser put it, borders as box-drawn frames, backgrounds as
// cell backgrounds. The diagrams write their grids into the same cells (grid), lit nodes and packets
// as light that the shader turns into glyphs by brightness (screen.ts, shaders.ts). Each frame the
// GPU composes the visible rows from the document layer at the page's scroll and the viewport layer
// (the header, a popup, a toast, the selection and the focus) over it, one glyph per cell, nothing
// else. The DOM under the canvas keeps the links, the focus, the selection and the screen reader.
//
// Loaded by import() from ../index.ts only when the mode turns on. mountGl returns null where WebGL2
// is not there and the mode keeps its CSS look. With prefers-reduced-motion nothing of its own
// moves (no cursor); a frame is drawn only when something changed (a scroll, a diagram's tick, the
// page), at 30 a second at most, never while the tab is hidden, at a capped device pixel ratio.

import type { Grid, Over } from "../grid";
import { CANDIDATES, CELL as CELL_PX, chooseRamp, due, fontPx, pickDpr } from "./ramp";
import { type Reader, cells, invert, read, readView } from "./read";
import { Charset, Layer, TEXT, rgb, tone } from "./screen";
import { COMPOSE, VERT } from "./shaders";

export interface Display {
  destroy(): void;
  /** A diagram's grid (and its frame's overlay), drawn where its <pre> is laid out. */
  grid(pre: HTMLElement, g: Grid, over?: Over): void;
  /** The font size, in px, at which LabMono's advance is one cell: the page's text is set in it. */
  fontPx: number;
}

const FPS = 30;
const RAMP_N = 14;
const ATLAS_COLS = 32;
const BG: [number, number, number] = [0x07 / 255, 0x09 / 255, 0x0a / 255];
/** What the display draws itself (the diagrams), or what is not to be seen. */
const SKIP = "canvas, .ascii-dg, .ascii-dg-fx, .ascii-src, .ascii-bg, .ascii-said, .np-slot, script, style, template";
const SEED = [...` !"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_\`abcdefghijklmnopqrstuvwxyz{|}~`,
  ..."─│┌┐└┘├┤┬┴┼╭╮╰╯┄┆═║╔╗╚╝▶◀▲▼■□▓▒░█·…–—×⇄→←↑↓≠≈°", ..."ąćęłńóśźżĄĆĘŁŃÓŚŹŻ"];

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

function program(gl: WebGL2RenderingContext, fs: string, uniforms: string[]): Prog | null {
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
  const v = sh(gl.VERTEX_SHADER, VERT), f = sh(gl.FRAGMENT_SHADER, fs);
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
  const canvas = document.createElement("canvas");
  canvas.className = "ascii-screen";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  const prog = program(gl, COMPOSE, ["uDocA", "uDocFg", "uDocBg", "uViewA", "uViewFg", "uViewBg", "uAtlas", "uCell", "uHeight", "uScroll", "uAtlasCols", "uBoldRow", "uAtlasRows", "uRampN", "uInk", "uBg"]);
  if (!prog) return null;
  gl.bindVertexArray(gl.createVertexArray());
  const tex = { docA: texture(gl, gl.NEAREST), docFg: texture(gl, gl.NEAREST), docBg: texture(gl, gl.NEAREST), viewA: texture(gl, gl.NEAREST), viewFg: texture(gl, gl.NEAREST), viewBg: texture(gl, gl.NEAREST), atlas: texture(gl, gl.LINEAR) };

  let dpr = pickDpr(devicePixelRatio), cols = 0, rows = 0, cssH = 0, ramp: string[] = [], ink: number[] = [], px = fontPx(0), atlasRows = 1;
  const cs = new Charset(1 + RAMP_N);
  // The characters a page is likely to use, in the atlas from the start: a new one later means the
  // atlas is drawn and uploaded again, a long task on a slow phone, so that should be rare.
  for (const ch of SEED) cs.index(ch);
  const doc = new Layer(1, 1), view = new Layer(1, 1);
  const rd: Reader = { cs, cw: CELL_PX.w, ch: CELL_PX.h, doc, view, skip: (el) => el.matches(SKIP), fixed: [], cursorAfter: ".hero__lead, main h1", cursor: null };
  const grids = new Map<HTMLElement, { g: Grid; over?: Over }>();
  let docDirty = true, viewDirty = true, atlasDirty = true, drawDirty = true, docUp = true, viewUp = true;
  let raf = 0, last = -1e9, frames = 0, lost = false, lastScroll = -1, cursorOn = true, cursorT = 0, msSum = 0, msN = 0;
  let resizeT = 0;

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
  };
  const upload = (t: WebGLTexture, l: Layer, data: Uint8Array): void => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, l.cols, l.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  };

  /** The grid from the canvas's own box (100lvh: a phone's address bar coming and going does not resize it). */
  const size = (): boolean => {
    const r = canvas.getBoundingClientRect();
    const d = pickDpr(devicePixelRatio);
    const c = Math.ceil(r.width / CELL_PX.w), w = Math.ceil(r.height / CELL_PX.h);
    if (c === cols && w === rows && d === dpr && cssH === r.height) return false;
    const relayout = c !== cols || d !== dpr;
    cols = c; rows = w; cssH = r.height;
    if (d !== dpr) { dpr = d; remeasure(); }
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    viewDirty = true;
    if (relayout) docDirty = true;
    return relayout;
  };

  /** The page read into the document layer, then the diagrams drawn back over their places. */
  const rebuildDoc = (): void => {
    const docRows = Math.ceil(Math.max(root.scrollHeight, cssH) / CELL_PX.h) + 1;
    doc.resize(cols, docRows);
    const t0 = performance.now();
    read(rd, document.body);
    canvas.dataset.read = (performance.now() - t0).toFixed(1);
    canvas.dataset.reads = String(Number(canvas.dataset.reads ?? 0) + 1);
    canvas.dataset.readLog = `${canvas.dataset.readLog ?? ""} ${Math.round(t0)}:${canvas.dataset.why ?? "start"}`.slice(-400);
    for (const [pre, g] of grids) if (pre.isConnected) drawGrid(pre, g.g, g.over);
    if (rd.cursor && cursorOn && !opts.still) doc.glyph(rd.cursor[0], rd.cursor[1], cs.index("█"), TEXT);
    docDirty = false;
    viewDirty = true;
    drawDirty = docUp = true;
  };
  /** The viewport layer: the fixed and sticky elements, then the selection and the focus inverted. */
  const rebuildView = (): void => {
    view.resize(cols, rows);
    readView(rd);
    const sel = getSelection();
    if (sel && !sel.isCollapsed) for (let i = 0; i < sel.rangeCount; i++) invert(rd, sel.getRangeAt(i).getClientRects(), TEXT);
    const f = document.activeElement;
    if (f && f !== document.body && f.matches(":focus-visible")) invert(rd, f.getClientRects(), rgb(getComputedStyle(f).color) ?? TEXT);
    viewDirty = false;
    drawDirty = viewUp = true;
  };
  const drawGrid = (pre: HTMLElement, g: Grid, over?: Over): void => {
    const rect = pre.getBoundingClientRect();
    if (!rect.width) return;
    const [r0, c0] = cells(rd, rect, scrollY);
    doc.erase(r0, c0, r0 + g.rows - 1, c0 + g.w - 1);
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.w; c++) {
      let ch = g.get(r, c), k = g.cls(r, c);
      const o = over?.get(r * g.w + c);
      if (o) { if (o[0] !== null) ch = o[0]; k = o[1]; }
      if (ch === " " && !/\b(fill|inv)\b/.test(k)) continue;
      const t = tone(k, ch);
      if (t.bg) doc.fill(r0 + r, c0 + c, r0 + r, c0 + c, t.bg);
      if (t.lum > 0) doc.light(r0 + r, c0 + c, t.lum, t.fg);
      else if (ch !== " ") doc.glyph(r0 + r, c0 + c, cs.index(ch), t.fg, t.bold);
    }
  };

  const draw = (now: number): void => {
    const start = performance.now();
    size();
    if (atlasDirty || cs.dirty) uploadAtlas();
    if (docDirty) rebuildDoc();
    if (cs.dirty) uploadAtlas();
    const sy = scrollY;
    if (sy !== lastScroll) { lastScroll = sy; viewDirty = true; }
    if (viewDirty) rebuildView();
    // The cursor, where the hero's words end: a block that blinks, as a terminal's does.
    if (rd.cursor && !opts.still && now - cursorT > 530) {
      cursorT = now; cursorOn = !cursorOn;
      if (cursorOn) doc.glyph(rd.cursor[0], rd.cursor[1], cs.index("█"), TEXT); else doc.erase(rd.cursor[0], rd.cursor[1], rd.cursor[0], rd.cursor[1]);
      drawDirty = docUp = true;
    }
    if (!drawDirty) return;
    drawDirty = false;
    // Only a layer that changed goes up again: a scroll moves nothing in the document's.
    if (docUp) { upload(tex.docA, doc, doc.a); upload(tex.docFg, doc, doc.fg); upload(tex.docBg, doc, doc.bg); docUp = false; }
    if (viewUp) { upload(tex.viewA, view, view.a); upload(tex.viewFg, view, view.fg); upload(tex.viewBg, view, view.bg); viewUp = false; }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog.p);
    ([tex.docA, tex.docFg, tex.docBg, tex.viewA, tex.viewFg, tex.viewBg, tex.atlas] as const).forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform1i(prog.u.uDocA, 0); gl.uniform1i(prog.u.uDocFg, 1); gl.uniform1i(prog.u.uDocBg, 2);
    gl.uniform1i(prog.u.uViewA, 3); gl.uniform1i(prog.u.uViewFg, 4); gl.uniform1i(prog.u.uViewBg, 5);
    gl.uniform1i(prog.u.uAtlas, 6);
    gl.uniform2f(prog.u.uCell, CELL_PX.w * dpr, CELL_PX.h * dpr);
    gl.uniform1f(prog.u.uHeight, canvas.height);
    gl.uniform1f(prog.u.uScroll, sy * dpr);
    gl.uniform1i(prog.u.uAtlasCols, ATLAS_COLS);
    gl.uniform1i(prog.u.uBoldRow, atlasRows);
    gl.uniform1f(prog.u.uAtlasRows, atlasRows * 2);
    gl.uniform1i(prog.u.uRampN, ramp.length);
    gl.uniform1fv(prog.u.uInk, Float32Array.from({ length: 24 }, (_, i) => ink[i] ?? 1));
    gl.uniform3fv(prog.u.uBg, BG);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frames++;
    // What the frame cost the main thread, for the tests and a profiler: the count and the mean of
    // the last frames, in data attributes.
    msSum += performance.now() - start; msN++;
    if (msN >= 10) { canvas.dataset.ms = (msSum / msN).toFixed(2); msSum = 0; msN = 0; }
    canvas.dataset.frames = String(frames);
  };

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
  const onLost = (e: Event): void => { e.preventDefault(); lost = true; stop(); canvas.dataset.state = "lost"; };
  // The page changing under the display: read again. The diagrams' own <pre>s change as they draw
  // (ignored: the display draws them itself); a fixed element changing (a popup typing in) needs
  // only the viewport layer; the canvas's own attributes are its own business.
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      const t = m.target instanceof Element ? m.target : m.target.parentElement;
      if (!t || t === canvas || t.closest("canvas")) continue;
      // The canvas's own coming and going is not the page changing.
      if (m.type === "childList" && [...m.addedNodes, ...m.removedNodes].every((n) => n === canvas)) continue;
      // An attribute set to what it already was changes nothing.
      if (m.type === "attributes" && m.attributeName && t.getAttribute(m.attributeName) === m.oldValue) continue;
      // A drawing's own layers change as it draws, and its wrapper's font is the cell's: not the page.
      if (t.closest(".ascii-dg-wrap") && (m.type !== "attributes" || m.attributeName === "style")) continue;
      if (rd.fixed.some((f) => f === t || f.contains(t))) { viewDirty = true; continue; }
      docDirty = true;
      // What asked for the page to be read again, for a profile.
      canvas.dataset.why = `${m.type}:${t.tagName}.${t.className}${m.attributeName ? `[${m.attributeName}]` : ""}`;
      return;
    }
  });

  const display: Display = {
    fontPx: px,
    grid(pre, g, over) {
      const was = grids.get(pre);
      grids.set(pre, { g, over });
      // The same drawing with nothing over it, again: nothing to draw.
      if (was && was.g === g && !was.over?.size && !over?.size) return;
      if (!docDirty) { drawGrid(pre, g, over); drawDirty = docUp = true; }
    },
    destroy() {
      stop();
      mo.disconnect();
      clearTimeout(resizeT);
      document.removeEventListener("visibilitychange", onVisible);
      removeEventListener("resize", onResize);
      document.removeEventListener("selectionchange", onView);
      document.removeEventListener("focusin", onView);
      document.removeEventListener("focusout", onView);
      canvas.removeEventListener("webglcontextlost", onLost);
      root.style.removeProperty("--ascii-font");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };

  // The document layer's glyphs as text, a region of cells (a light reads as ░, nothing as a space),
  // for the tests to check that what the page says stays said.
  Object.defineProperty(canvas, "asciiText", { value: (r0: number, c0: number, rows: number, cols: number): string[] => {
    const out: string[] = [];
    for (let r = r0; r < r0 + rows; r++) {
      let line = "";
      for (let c = c0; c < c0 + cols; c++) { const g = doc.glyphAt(r, c); line += g >= cs.first ? cs.chars[g - cs.first] : g > 0 ? "░" : doc.lightAt(r, c) > 0 ? "░" : " "; }
      out.push(line);
    }
    return out;
  } });
  document.body.prepend(canvas);
  canvas.dataset.state = opts.still ? "still" : "live";
  remeasure();
  size();
  draw(performance.now());
  // LabMono may still be on its way: measured and read again in it when it lands.
  document.fonts?.load(`${px}px LabMono`).then(() => { if (!lost && canvas.isConnected) { remeasure(); docDirty = true; } }, () => undefined);
  start();
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: ["class", "hidden", "style", "data-state", "data-open", "data-on", "aria-expanded", "open"] });
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("resize", onResize);
  document.addEventListener("selectionchange", onView);
  document.addEventListener("focusin", onView);
  document.addEventListener("focusout", onView);
  canvas.addEventListener("webglcontextlost", onLost);
  return display;
}

