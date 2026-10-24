// The ASCII display: the page's background as a real character-cell display, drawn by the GPU. A
// fixed canvas behind the page, divided into cells the size of the mode's own characters (ramp.ts,
// CELL), shows "the way in" as a room (scene.ts) rendered through the three passes in shaders.ts: the
// scene at one fragment per cell, each cell's light read into a glyph from an atlas of LabMono
// characters, the atlas composed at device resolution. More light, denser glyph: the key light's
// pool on the floor, the pointer's green light and the packets riding the pipes are all written in
// characters, the same font and pitch the page's text is set in.
//
// Loaded by import() from ../index.ts only when the mode turns on, so a normal visit never fetches it.
// mountGl returns null where WebGL2 is not there (or a program fails to compile) and the mode keeps
// its CSS field instead. With prefers-reduced-motion the display draws one frame and stops; otherwise
// it runs at 30 frames a second at most, at a capped device pixel ratio, and not while the tab is hidden.

import { CANDIDATES, CELL as CELL_PX, DIRECTIONS, chooseRamp, due, fontPx, pickDpr } from "./ramp";
import { PACKETS, camera, keyLight, packetsAt } from "./scene";
import { CELL, COMPOSE, SCENE, VERT } from "./shaders";

export interface Display { destroy(): void }

const FPS = 30;
const RAMP_N = 14;
const BG: [number, number, number] = [0x07 / 255, 0x09 / 255, 0x0a / 255];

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

/** A texture the size of the grid, drawn into by one pass and read by the next. */
function target(gl: WebGL2RenderingContext, filter: number): { tex: WebGLTexture; fb: WebGLFramebuffer } {
  const tex = gl.createTexture()!, fb = gl.createFramebuffer()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb };
}

/** The atlas: every ramp glyph and the four line glyphs, drawn once in LabMono at the cell's device
 * size, lightest first; and each ramp glyph's measured ink, which the cell pass evens the steps with.
 * Measured on the drawing, not assumed, so whatever font a glyph is set in, its weight is right. */
function atlas(cw: number, ch: number): { image: ImageData; ink: number[]; n: number; advance: number } | null {
  const mc = document.createElement("canvas");
  mc.width = cw; mc.height = ch;
  const mx = mc.getContext("2d", { willReadFrequently: true });
  if (!mx) return null;
  const px = ch / 1.2;
  const font = `${px}px LabMono, ui-monospace, monospace`;
  mx.font = font; mx.textAlign = "center"; mx.textBaseline = "middle"; mx.fillStyle = "#fff";
  const cover = (chr: string): number => {
    mx.clearRect(0, 0, cw, ch);
    mx.fillText(chr, cw / 2, ch / 2 + px * 0.04);
    const d = mx.getImageData(0, 0, cw, ch).data;
    let s = 0;
    for (let i = 3; i < d.length; i += 4) s += d[i];
    return s / (255 * cw * ch);
  };
  const ramp = chooseRamp(CANDIDATES.map((c) => [c, cover(c)]), RAMP_N);
  const chars = [...ramp.map(([c]) => c), ...DIRECTIONS];
  const ac = document.createElement("canvas");
  ac.width = cw * chars.length; ac.height = ch;
  const ax = ac.getContext("2d", { willReadFrequently: true });
  if (!ax) return null;
  ax.font = font; ax.textAlign = "center"; ax.textBaseline = "middle"; ax.fillStyle = "#fff";
  chars.forEach((c, i) => ax.fillText(c, i * cw + cw / 2, ch / 2 + px * 0.04));
  mx.font = "100px LabMono, ui-monospace, monospace";
  return { image: ax.getImageData(0, 0, ac.width, ac.height), ink: ramp.map(([, v]) => v), n: ramp.length, advance: mx.measureText("M").width / 100 };
}

/** Mounts the display behind the page; null where it cannot run, and nothing is left behind then. */
export function mountGl(opts: { still: boolean }): Display | null {
  const root = document.documentElement;
  const canvas = document.createElement("canvas");
  canvas.className = "ascii-screen";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  const scene = program(gl, SCENE, ["uGrid", "uAspect", "uTime", "uEye", "uAt", "uKey", "uPointer", "uPk", "uPkCol"]);
  const cell = program(gl, CELL, ["uScene", "uGrid", "uN", "uInk"]);
  const compose = program(gl, COMPOSE, ["uCells", "uAtlas", "uScene", "uCell", "uGrid", "uAtlasN", "uBg", "uGlow"]);
  if (!scene || !cell || !compose) return null;
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const sceneT = target(gl, gl.LINEAR), cellT = target(gl, gl.NEAREST);
  const atlasTex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  let dpr = pickDpr(devicePixelRatio), cols = 0, rows = 0, ink: number[] = [], n = 0, atlasN = 1;
  let raf = 0, last = -1e9, frames = 0, lost = false, t0 = performance.now(), msSum = 0, msN = 0;
  const pointer: [number, number, number] = [0, 0, 0];
  const pk = new Float32Array(PACKETS * 4), pkCol = new Float32Array(PACKETS * 3);

  const glyphs = (): void => {
    const a = atlas(CELL_PX.w * dpr, CELL_PX.h * dpr);
    if (!a) return;
    ink = a.ink; n = a.n; atlasN = a.n + DIRECTIONS.length;
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a.image);
    // The page's text in the mode is set to the same cell: this font size puts LabMono's advance at
    // exactly one cell, measured on this machine.
    root.style.setProperty("--ascii-font", `${fontPx(a.advance).toFixed(3)}px`);
  };

  /** The grid from the canvas's own box (100lvh: a phone's address bar coming and going does not resize it). */
  const size = (): boolean => {
    const r = canvas.getBoundingClientRect();
    const d = pickDpr(devicePixelRatio);
    const c = Math.ceil(r.width / CELL_PX.w), w = Math.ceil(r.height / CELL_PX.h);
    if (c === cols && w === rows && d === dpr) return false;
    cols = c; rows = w;
    if (d !== dpr) { dpr = d; glyphs(); }
    canvas.width = cols * CELL_PX.w * dpr;
    canvas.height = rows * CELL_PX.h * dpr;
    for (const t of [sceneT, cellT]) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    return true;
  };

  const draw = (now: number): void => {
    if (lost) return;
    const start = performance.now();
    size();
    const t = (now - t0) / 1000;
    const aspect = (cols * CELL_PX.w) / (rows * CELL_PX.h);
    const cam = camera(t, scrollY, [pointer[0] * pointer[2], pointer[1] * pointer[2]], aspect);
    const key = keyLight(t);
    packetsAt(t).forEach((p, i) => {
      pk.set(p ? [...p.pos, 1] : [0, 0, 0, 0], i * 4);
      pkCol.set(p ? p.colour : [0, 0, 0], i * 3);
    });
    // 1. the room, one fragment per cell
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneT.fb);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(scene.p);
    gl.uniform2f(scene.u.uGrid, cols, rows);
    gl.uniform1f(scene.u.uAspect, aspect);
    gl.uniform1f(scene.u.uTime, t);
    gl.uniform3fv(scene.u.uEye, cam.eye);
    gl.uniform3fv(scene.u.uAt, cam.at);
    gl.uniform3fv(scene.u.uKey, key);
    gl.uniform3fv(scene.u.uPointer, pointer);
    gl.uniform4fv(scene.u.uPk, pk);
    gl.uniform3fv(scene.u.uPkCol, pkCol);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2. each cell's glyph and colour
    gl.bindFramebuffer(gl.FRAMEBUFFER, cellT.fb);
    gl.useProgram(cell.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneT.tex);
    gl.uniform1i(cell.u.uScene, 0);
    gl.uniform2f(cell.u.uGrid, cols, rows);
    gl.uniform1i(cell.u.uN, n);
    gl.uniform1fv(cell.u.uInk, Float32Array.from({ length: 24 }, (_, i) => ink[i] ?? 1));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 3. the glyphs, at device resolution
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(compose.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cellT.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sceneT.tex);
    gl.uniform1i(compose.u.uCells, 0);
    gl.uniform1i(compose.u.uAtlas, 1);
    gl.uniform1i(compose.u.uScene, 2);
    gl.uniform2f(compose.u.uCell, CELL_PX.w * dpr, CELL_PX.h * dpr);
    gl.uniform2f(compose.u.uGrid, cols, rows);
    gl.uniform1f(compose.u.uAtlasN, atlasN);
    gl.uniform3fv(compose.u.uBg, BG);
    gl.uniform1f(compose.u.uGlow, 0.22);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frames++;
    // What the frame cost the main thread (the GPU's own time is not measurable here), for the tests
    // and a profiler: the count and the mean of the last frames, in data attributes.
    msSum += performance.now() - start; msN++;
    if (msN >= 30) { canvas.dataset.ms = (msSum / msN).toFixed(2); msSum = 0; msN = 0; }
    canvas.dataset.frames = String(frames);
  };

  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    if (!due(now, last, FPS)) return;
    last = now;
    draw(now);
  };
  const start = (): void => { if (!raf && !opts.still && !document.hidden) raf = requestAnimationFrame(loop); };
  const stop = (): void => { cancelAnimationFrame(raf); raf = 0; };

  const onVisible = (): void => { if (document.hidden) stop(); else start(); };
  const onMove = (e: PointerEvent): void => {
    const r = canvas.getBoundingClientRect();
    pointer[0] = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer[1] = 1 - ((e.clientY - r.top) / r.height) * 2;
    pointer[2] = 1;
  };
  const onOut = (e: PointerEvent): void => { if (!e.relatedTarget) pointer[2] = 0; };
  // Still: one frame now, one more when the window changes (a new size, the font arriving).
  const onResize = (): void => { if (opts.still) draw(performance.now()); };
  const onLost = (e: Event): void => { e.preventDefault(); lost = true; stop(); canvas.dataset.state = "lost"; };

  document.body.prepend(canvas);
  canvas.dataset.state = opts.still ? "still" : "live";
  glyphs();
  size();
  draw(performance.now());
  // LabMono may still be on its way: the atlas is drawn again in it when it lands.
  document.fonts?.load(`${CELL_PX.h / 1.2}px LabMono`).then(() => { if (!lost && canvas.isConnected) { glyphs(); if (opts.still) draw(performance.now()); } }, () => undefined);
  start();
  document.addEventListener("visibilitychange", onVisible);
  addEventListener("resize", onResize);
  canvas.addEventListener("webglcontextlost", onLost);
  if (!opts.still && matchMedia("(hover: hover)").matches) {
    addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);
  }
  return {
    destroy() {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      removeEventListener("resize", onResize);
      removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onOut);
      canvas.removeEventListener("webglcontextlost", onLost);
      root.style.removeProperty("--ascii-font");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
