// The landing page's centrepiece in ASCII mode (mounted by landing.ts as the mode's extras): the cluster as a lit, slowly turning geodesic shell, drawn
// in characters on the page's own cell grid (play.core's way: a small grid rebuilt from maths every
// frame, 30 a second, text in a <pre>). An icosphere of 80 facets and 42 nodes, lit from where the
// pointer is (or by a light that circles it slowly, where there is no pointer), each facet's
// brightness its character's density; the far side shows through the dark facets as a dotted cage,
// so the shell has depth. A few packets run its edges: the cluster's own traffic.
//
// Then the page's story, as an object. Now and then, or when the visitor clicks the shell, a packet
// leaves the visitor's pointer, crosses the page and hits a node: the light turns to it, the node
// and its facets go red and the threat spreads along its edges (the attack); a ring runs over the
// surface (Falco detects); the node's edges are cut and the node marked × as the red is wiped off
// (Talon terminates the pod), and a new one comes back green (rescheduled); a log line is typed
// under the shell as each happens, the way the SIEM records it. The caption's first word is a
// link to the real thing: the cluster you can attack.
//
// Cost: ~1800 cells on a desktop, ~900 on a phone, each frame well under 2 ms of maths and twelve
// text nodes rewritten (one per colour, so there is no span churn); the packet over the page is
// eight spans the compositor moves. Nothing while off screen, in a hidden tab, paused by the
// visitor, or under reduced motion (one still frame then). No canvas, no WebGL, no HTML strings,
// no inline styles but the sizes and positions set through CSSOM. The grid itself is src/ascii/tui.css;
// this file and terminal.css are the landing page's own, not copied to the other repositories.

const FPS = 30;
import { gridWidth } from "../ascii/tui";

const CELL_W = 8, ROW_H = 16;

// ---------- the icosphere: an icosahedron, each face split in four ----------
type V3 = [number, number, number];
const PHI = (1 + Math.sqrt(5)) / 2;
const norm = ([x, y, z]: V3): V3 => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const ICO_V: V3[] = ([[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]] as V3[]).map(norm);
const ICO_F: [number, number, number][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
const VERTS: V3[] = [...ICO_V];
const FACES: [number, number, number][] = [];
const EDGES: [number, number][] = [];
{
  const mids = new Map<string, number>();
  const mid = (a: number, b: number): number => {
    const k = a < b ? `${a}:${b}` : `${b}:${a}`;
    let i = mids.get(k);
    if (i === undefined) { i = VERTS.length; VERTS.push(norm([(VERTS[a][0] + VERTS[b][0]) / 2, (VERTS[a][1] + VERTS[b][1]) / 2, (VERTS[a][2] + VERTS[b][2]) / 2])); mids.set(k, i); }
    return i;
  };
  for (const [a, b, c] of ICO_F) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    FACES.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  const seen = new Set<string>();
  for (const f of FACES) for (let i = 0; i < 3; i++) { const a = f[i], b = f[(i + 1) % 3]; const k = a < b ? `${a}:${b}` : `${b}:${a}`; if (!seen.has(k)) { seen.add(k); EDGES.push(a < b ? [a, b] : [b, a]); } }
}
/** The edges out of each node (for the traffic and the threat's spread) and the faces round it (for the attack's tint). */
const OUT: number[][] = VERTS.map((_, v) => EDGES.map((e, i) => (e[0] === v || e[1] === v ? i : -1)).filter((i) => i >= 0));
const AROUND: number[][] = VERTS.map((_, v) => FACES.map((f, i) => (f.includes(v) ? i : -1)).filter((i) => i >= 0));

// ---------- the look ----------
/** Every character drawn, by index: the density ramp (0, a space, to 8; the shell's own light
 * stops at 7, the 8th is the ring's front), then the lines, the nodes and the traffic. One table
 * for every layer; a layer is a colour. */
const GLYPHS = " ·:=+*#%@╱╲─│●○∙×";
const RAMP_LIT = 7, RAMP_TOP = 8, DIAG_UP = 9, DIAG_DOWN = 10, HORIZ = 11, VERT = 12, NODE = 13, NODE_FAR = 14, PACKET = 15, CROSS = 16;
/** The layers, each a <pre> of its own colour (terminal.css): the far cage, the near wire, five
 * steps of green by brightness, the traffic, and the attack's colours (red, its dim red, amber,
 * the response's green). */
const LAYERS = ["far", "wire", "g0", "g1", "g2", "g3", "g4", "entry", "attack", "threat", "detect", "respond"] as const;
type Layer = (typeof LAYERS)[number];
const LI: Record<Layer, number> = Object.fromEntries(LAYERS.map((l, i) => [l, i])) as Record<Layer, number>;
const GREENS = [LI.g0, LI.g1, LI.g2, LI.g3, LI.g4];
/** Brightness at which each green step begins. */
const STEPS = [0, 0.2, 0.45, 0.75, 0.9];
/** The light: Lambert raised a little, a narrow specular, a floor so nothing lit is black. */
const AMBIENT = 0.03, DIFFUSE = 0.74, GAMMA = 1.5, SHINE = 48, SPECULAR = 0.3;
/** A cell's brightness: this much its facet's, the rest smooth between the facet's corners; then
 * a little ordered dither, so a facet is not one run of one character. */
const FLAT = 0.4, DITHER = [[-0.025, 0.01], [0.025, -0.01]];
/** The depth from which a node or an edge counts as on the near side. */
const NEAR = 0.05;
/** How fast the light eases to where it is wanted: at rest, and while it turns to an attack. */
const EASE = 0.08, EASE_TURN = 0.2;

/** The caption's segments (the first a link to the live cluster) and the short form for a narrow shell. */
const CAPTION = { wide: ["attack it", "falco ▸ detect", "talon ▸ respond", "siem ▸ record"], narrow: ["attack it", "detect", "respond", "record"] };
/** Between the segments: two spaces; where the row is shorter, a dot. */
const capGap = (w: number): string => (w >= 64 ? "  " : w >= 42 ? " · " : "·");
const REAL = { wide: "attack it for real →", narrow: "for real →" };
/** The SIEM's lines, one a source, typed as the phases happen; `{t}` the clock, `{p}` the pod hit, `{q}` the one scheduled for it. */
const LOG = {
  wide: ["{t}  falco  Terminal shell in container  pod/target-{p}", "{t}  talon  terminate target-{p} → target-{q} up", "{t}  siem   3 events indexed ✓"],
  narrow: ["{t} falco  shell  target-{p}", "{t} talon  {p} → {q} up", "{t} siem   indexed ✓"],
};
const TYPE_CPS = 60;

/** The attack's phases, in seconds from the packet's arrival (its flight before that takes as long
 * as the way is: FLIGHT_CPS cells a second, within FLIGHT_MIN and FLIGHT_MAX). */
const FLIGHT_CPS = 50, FLIGHT_MIN = 0.5, FLIGHT_MAX = 1.6;
const T_HIT = 0.35; // the node and its facets red
const T_SPREAD = T_HIT + 0.35; // the threat along the node's edges
const T_RING = T_SPREAD + 1.0; // the ring over the surface, the red staying under it
const T_WIPE = T_RING + 0.4; // the edges cut, the node ×, the red wiped off outward
const T_CUT = T_WIPE + 0.6; // the × held
const T_BACK = T_CUT + 0.9; // a new node, green, its pulse contracting, its edges growing back
const T_END = T_BACK + 1.6; // the log's last line typed
const REST = 8; // the log held after, and the link saying where the real one is
const RING_REACH = Math.PI * 0.62, RING_WIDTH = 0.06, RING_BAND = 0.25;
/** The packet over the page: its cells behind the head, head first (the head and the next are
 * dots; the rest take the line's glyph). */
const TRAIL = 8;

/** One attack: when the packet arrives, which node, and where it set out from (client px). */
interface Hit { at: number; node: number; from: [number, number]; fly: number; pod: string; next: string }

/** `normal`: in the normal look (the mode off), in the hero's card (terminal.css), not on the grid. */
export function mountOrb(host: HTMLElement, still: boolean, normal = false): () => void {
  const el = document.createElement("div");
  el.className = "ascii-orb";
  const scene = document.createElement("div");
  scene.className = "ascii-orb__scene";
  scene.setAttribute("aria-hidden", "true");
  const pres = LAYERS.map((l) => {
    const p = document.createElement("pre");
    p.className = `ascii-orb__l ascii-orb__${l}`;
    p.append(document.createTextNode(""));
    scene.append(p);
    return p;
  });
  // The caption, with the live cluster's link and the pause control, and the SIEM's three lines.
  const cap = document.createElement("p");
  cap.className = "ascii-orb__cap";
  const link = document.createElement("a");
  link.className = "ascii-orb__cap-0";
  link.href = "/cluster/";
  const capSpans: HTMLElement[] = [link, ...[1, 2, 3].map((i) => { const s = document.createElement("span"); s.className = `ascii-orb__cap-${i}`; return s; })];
  const pause = document.createElement("button");
  pause.type = "button";
  pause.className = "ascii-orb__pause";
  const log = document.createElement("pre");
  log.className = "ascii-orb__log";
  log.setAttribute("aria-hidden", "true");
  const logLines = [0, 1, 2].map(() => { const s = document.createElement("span"); log.append(s, "\n"); return s; });
  el.append(scene, cap, log);
  host.append(el);
  // The packet over the page: a fixed layer on the page's grid, its cells spans the compositor moves.
  const shot = document.createElement("div");
  shot.className = "ascii-orb__shot";
  shot.setAttribute("aria-hidden", "true");
  const shotCells = Array.from({ length: TRAIL }, (_, i) => { const s = document.createElement("span"); s.className = i < 2 ? "ascii-orb__shot-head" : "ascii-orb__shot-tail"; s.hidden = true; shot.append(s); return s; });
  document.body.append(shot);

  // ---------- size: beside the words where the screen is wide, under them where it is not ----------
  let W = 0, H = 0, R = 0, side = false, form: "wide" | "narrow" = "wide";
  const buf: Uint8Array[] = []; // per layer, a byte per cell: an index into GLYPHS, 0 a space
  let rect = { left: 0, top: 0, width: 1, height: 1 }; // the scene on screen, kept from a scroll or a resize
  const place = (): void => { const b = scene.getBoundingClientRect(); rect = { left: b.left, top: b.top, width: b.width || 1, height: b.height || 1 }; };
  function size(): void {
    const cs = getComputedStyle(document.documentElement);
    const total = Math.floor(gridWidth() / CELL_W);
    const cols = parseInt(cs.getPropertyValue("--cols")) || 40;
    // Beside the hero's words from 1440 px (180 cells: the column's 120 and room either side of it),
    // 64 columns flush with the column's right edge, the words keeping to the rest less two of gap
    // (terminal.css). Below the words otherwise, and small there: on a phone the shell is an aside to the words, not the page's
    // headline, so it keeps to 32 columns (16 rows) however wide the measure, and to 24 (12 rows)
    // on a phone's measure.
    side = !normal && total >= 180;
    // In the normal look the stylesheet places the card, beside the words on a desktop and under them
    // on a tablet, the shell 48 columns in both; not on a phone.
    W = normal ? 48 : side ? 64 : Math.min(cols < 60 ? 24 : 32, cols);
    W -= W % 2;
    H = W / 2;
    R = (H - 2) / 2;
    form = W >= 64 ? "wide" : "narrow";
    el.classList.toggle("ascii-orb--side", side);
    host.classList.toggle("ascii-orb-side", side);
    // Not on a phone: under the words on a phone's measure it took the eye from what the page is
    // about, so there it is not shown at all (the observer below then finds it off screen and draws
    // nothing). A laptop too narrow for it beside the words still has it under them, small.
    el.hidden = normal ? !matchMedia("(min-width: 760px)").matches : !side && cols < 60;
    // The caption keeps its row under a small shell: the box as wide as the caption needs (40
    // columns, never more than the measure), the scene its own W.
    el.style.setProperty("--orb-w", `${(side || normal ? W : Math.min(cols, Math.max(W, 40))) * CELL_W}px`);
    el.style.setProperty("--orb-sw", `${W * CELL_W}px`);
    el.style.setProperty("--orb-h", `${H * ROW_H}px`);
    host.style.setProperty("--orb-rows", side ? String(H + 4) : "0");
    host.style.setProperty("--orb-cols", side ? String(W) : "0");
    buf.length = 0;
    for (let i = 0; i < LAYERS.length; i++) buf.push(new Uint8Array(W * H));
    const words = CAPTION[form], gap = capGap(W);
    cap.replaceChildren();
    const sep = (): HTMLSpanElement => { const g = document.createElement("span"); g.className = "ascii-orb__gap"; g.textContent = gap; return g; };
    words.forEach((w, i) => { capSpans[i].textContent = w; if (i) cap.append(sep()); cap.append(capSpans[i]); });
    cap.append(pause);
    logLines.forEach((s) => { s.textContent = ""; });
    place();
  }
  size();

  // ---------- the state ----------
  let t0 = performance.now(), last = -1, raf = 0, on = !still, seen = true, held = false, heldAt = 0;
  const light: V3 = [-0.6, 0.55, 0.42];
  const want: V3 = [...light] as V3;
  let pointer: [number, number] | null = null; // the pointer's last place, client px
  let hit: Hit | null = null, nextHit = 5, shown = -1, real = 0, over = false;
  // A click while a round is under way: the next round, the moment this one is over.
  let pending: { node: number; from?: [number, number] } | null = null;
  // The SIEM's lines being typed: each from when its phase began.
  const typing: ({ at: number; full: string } | null)[] = [null, null, null];
  // Rotated vertices, their projections, the facets' normals and brightness, this frame.
  const rv: V3[] = VERTS.map(() => [0, 0, 0]);
  const px = new Float32Array(VERTS.length), py = new Float32Array(VERTS.length);
  const fn: V3[] = FACES.map(() => [0, 0, 0]);
  const fi = new Float32Array(FACES.length), vi = new Float32Array(VERTS.length);
  // The cluster's own traffic: a few packets that run the lattice edge to edge.
  const runners: { edge: number; from: number; at: number; speed: number }[] = [];
  for (let i = 0; i < 4; i++) { const edge = Math.floor(Math.random() * EDGES.length); runners.push({ edge, from: EDGES[edge][0], at: Math.random(), speed: 0.55 + Math.random() * 0.35 }); }

  const clear = (i: number): void => { for (const b of buf) b[i] = 0; };
  /** The layer a cell is drawn on, or -1. */
  const layerOf = (i: number): number => { for (let l = 0; l < buf.length; l++) if (buf[l][i]) return l; return -1; };
  const clock = (d: Date): string => [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":");
  const hex4 = (): string => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0");
  /** A cell's place on the unit shell, or null outside it. */
  const onShell = (r: number, c: number): V3 | null => {
    const x = (c + 0.5 - W / 2) / (2 * R), y = (H / 2 - r - 0.5) / R;
    const d2 = x * x + y * y;
    return d2 > 0.98 ? null : [x, y, Math.sqrt(1 - d2)];
  };
  const angle = (p: V3, q: V3): number => Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));

  // ---------- one frame ----------
  function draw(t: number): void {
    const sec = (t - t0) / 1000;
    const yaw = 0.6 + sec * (Math.PI * 2 / 48);
    const tilt = 0.42 + Math.sin(sec * 0.11) * 0.12;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(tilt), sx = Math.sin(tilt);
    const ox = W / 2, oy = H / 2;
    for (let i = 0; i < VERTS.length; i++) {
      const [x0, y0, z0] = VERTS[i];
      const x1 = x0 * cy + z0 * sy, z1 = -x0 * sy + z0 * cy;
      const y2 = y0 * cx - z1 * sx, z2 = y0 * sx + z1 * cx;
      rv[i][0] = x1; rv[i][1] = y2; rv[i][2] = z2;
      px[i] = ox + x1 * 2 * R; py[i] = oy - y2 * R;
    }
    const phase = hit ? sec - hit.at : -1;
    const n = hit?.node ?? -1;
    // The light: it turns to an attack as the packet flies and stays on it until the pod is back;
    // otherwise it eases to where the pointer is, or circles slowly on its own.
    const turning = hit !== null && phase < T_BACK;
    if (turning) { want[0] = rv[n][0] * 0.6 - 0.25; want[1] = rv[n][1] * 0.6 + 0.35; want[2] = 0.6; }
    else if (pointer) aim(pointer[0], pointer[1]);
    else { want[0] = Math.cos(sec * 0.3) * 0.7 - 0.1; want[1] = 0.45 + Math.sin(sec * 0.3) * 0.3; want[2] = 0.7; }
    const ease = turning && phase < T_HIT ? EASE_TURN : EASE;
    for (let i = 0; i < 3; i++) light[i] += (want[i] - light[i]) * ease;
    const L = norm(light);
    const half = norm([L[0], L[1], L[2] + 1]);
    const shade = (v: V3): number => {
      const diff = Math.max(0, v[0] * L[0] + v[1] * L[1] + v[2] * L[2]);
      const spec = Math.pow(Math.max(0, v[0] * half[0] + v[1] * half[1] + v[2] * half[2]), SHINE);
      return Math.min(1, AMBIENT + Math.pow(diff, GAMMA) * DIFFUSE + spec * SPECULAR);
    };
    for (let i = 0; i < VERTS.length; i++) vi[i] = shade(rv[i]);
    for (let f = 0; f < FACES.length; f++) {
      const [a, b, c] = FACES[f];
      fn[f] = norm([rv[a][0] + rv[b][0] + rv[c][0], rv[a][1] + rv[b][1] + rv[c][1], rv[a][2] + rv[b][2] + rv[c][2]]);
      fi[f] = shade(fn[f]);
    }
    for (const b of buf) b.fill(0);

    // The attack's node: red with its facets from the hit to the wipe (dimmer once the threat has
    // spread), the red wiped off outward as Talon answers, cut off while answered, back green after.
    const red = phase >= 0 && phase < T_CUT ? AROUND[n] : null;
    const wipe = phase >= T_RING && phase < T_WIPE ? ((phase - T_RING) / (T_WIPE - T_RING)) * 0.8 : phase >= T_WIPE ? 9 : -1;
    const back = phase >= T_CUT && phase < T_BACK ? 1 - (phase - T_CUT) / (T_BACK - T_CUT) : 0;
    // A spotlight on the attack: the shell's brightest greens a step dimmer, its nodes hollow.
    const spot = phase >= 0 && phase < T_BACK ? 1 : 0;

    // The far side first, its edges as a dotted cage and its nodes faint; then the near facets over
    // it, each cell its brightness's character on the green of that brightness.
    for (const [a, b] of EDGES) {
      if (rv[a][2] > NEAR || rv[b][2] > NEAR) continue;
      line(px[a], py[a], px[b], py[b], (r, col) => { if (((r + col) & 1) === 0) buf[LI.far][r * W + col] = 1; });
    }
    for (let f = 0; f < FACES.length; f++) {
      if (fn[f][2] <= 0) continue;
      const [a, b, c] = FACES[f];
      const flat = fi[f] * FLAT, va = vi[a] * (1 - FLAT), vb = vi[b] * (1 - FLAT), vc = vi[c] * (1 - FLAT);
      const isRed = red?.includes(f) ?? false;
      tri(px[a], py[a], px[b], py[b], px[c], py[c], (r, col, w0, w1, w2) => {
        const v = Math.max(0, Math.min(1, flat + va * w0 + vb * w1 + vc * w2 + DITHER[r & 1][col & 1]));
        const g = Math.min(RAMP_LIT, Math.floor(v * (RAMP_LIT + 0.999)));
        const i = r * W + col;
        if (isRed) {
          // Red, shaded as the facet is but never darker than =, until the wipe has passed this cell.
          const p = onShell(r, col);
          if (!p || wipe < 0 || angle(p, rv[n]) > wipe) { buf[LI.far][i] = 0; buf[phase < T_SPREAD ? LI.attack : LI.threat][i] = Math.max(3, g); return; }
        }
        if (g === 0) return;
        buf[LI.far][i] = 0;
        let step = 0;
        while (step < STEPS.length - 1 && v >= STEPS[step + 1]) step++;
        buf[GREENS[step >= 3 ? step - spot : step]][i] = g;
      });
    }
    // The near edges: the line's glyph, a green darker than the facet's across a lit one (so the
    // geodesic shows on the lit side too), the wire across a dark one, dark red through the red;
    // dashed and red round the answered node while it is cut off, growing back green at the end.
    const cutting = phase >= T_RING && phase < T_BACK;
    const regrow = phase >= T_BACK - 0.3 && phase < T_BACK ? (phase - (T_BACK - 0.3)) / 0.3 : -1;
    for (const [a, b] of EDGES) {
      if (rv[a][2] < NEAR || rv[b][2] < NEAR) continue;
      const own = cutting && (a === n || b === n);
      const fromN = a === n ? [px[a], py[a], px[b], py[b]] : [px[b], py[b], px[a], py[a]];
      line(fromN[0], fromN[1], fromN[2], fromN[3], (r, col, g, s, k) => {
        const i = r * W + col;
        const l = layerOf(i);
        if (own) {
          if (regrow >= 0 && s <= regrow) { clear(i); buf[LI.respond][i] = g; return; }
          if (k & 1) { clear(i); return; }
          clear(i); buf[LI.attack][i] = g; return;
        }
        if (l === LI.attack || l === LI.threat) { clear(i); buf[LI.threat][i] = g; return; }
        if (l === LI.respond || l === LI.detect) return;
        if (l >= LI.g1 && l <= LI.g4) { clear(i); buf[l - 1][i] = g; return; }
        clear(i);
        buf[LI.wire][i] = g;
      });
    }
    // The threat along the node's edges, head first.
    if (phase >= T_HIT && phase < T_SPREAD) {
      const k = (phase - T_HIT) / (T_SPREAD - T_HIT);
      for (const e of OUT[n]) {
        const [a, b] = EDGES[e];
        const to = a === n ? b : a;
        if (rv[to][2] < NEAR) continue;
        line(px[n], py[n], px[to], py[to], (r, col, g, s) => { if (s <= k) { const i = r * W + col; clear(i); buf[LI.attack][i] = g; } });
      }
    }
    // The nodes: near ones as dots, the far ones faint; the attacked one as the phase has it.
    for (let i = 0; i < VERTS.length; i++) {
      const z = rv[i][2];
      if (z < -NEAR && z > -0.75) continue;
      const r = Math.floor(py[i]), c = Math.floor(px[i]);
      if (r < 0 || r >= H || c < 0 || c >= W) continue;
      const k = r * W + c;
      if (z < 0) { if (layerOf(k) < 0) buf[LI.far][k] = NODE_FAR; continue; }
      clear(k);
      if (i === n && phase >= 0 && phase < T_RING) buf[LI.attack][k] = NODE;
      else if (i === n && phase >= T_RING && phase < T_CUT) {
        buf[LI.attack][k] = CROSS;
        // The kill, for a moment, bigger than a cell: the cells round the × red too.
        if (phase < T_RING + 0.25) for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0], [0, -2], [0, 2]]) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < H && cc >= 0 && cc < W) { clear(rr * W + cc); buf[LI.attack][rr * W + cc] = 1; } }
      } else if (i === n && phase >= T_CUT && phase < T_END + REST) buf[LI.respond][k] = NODE;
      // A lit node is a full dot in a bright green; one in the shadow is hollow, in the wire's colour.
      else if (vi[i] >= STEPS[2] && !spot) buf[vi[i] >= STEPS[4] ? LI.g4 : LI.g3][k] = NODE;
      else buf[vi[i] >= STEPS[2] ? LI.g2 : LI.wire][k] = NODE_FAR;
    }
    // The traffic: each packet along its edge, and on to the next from the node it reaches; shown
    // on the near side only, so it seems to come round from behind. Not while the cluster answers.
    if (!still && !(phase >= 0 && phase < T_BACK)) for (const run of runners) {
      run.at += run.speed / FPS;
      while (run.at >= 1) {
        run.at -= 1;
        const to = EDGES[run.edge][0] === run.from ? EDGES[run.edge][1] : EDGES[run.edge][0];
        const next = OUT[to].filter((e) => e !== run.edge);
        run.edge = next[Math.floor(Math.random() * next.length)];
        run.from = to;
      }
      const [a, b] = EDGES[run.edge];
      const to = a === run.from ? b : a;
      for (let tail = 0; tail < 2; tail++) {
        const at = run.at - tail * 0.06;
        if (at < 0) continue;
        const z = rv[run.from][2] + (rv[to][2] - rv[run.from][2]) * at;
        if (z < 0.1) continue;
        const r = Math.floor(py[run.from] + (py[to] - py[run.from]) * at), c = Math.floor(px[run.from] + (px[to] - px[run.from]) * at);
        if (r < 0 || r >= H || c < 0 || c >= W) continue;
        const i = r * W + c, l = layerOf(i);
        if (l >= 0 && buf[l][i] >= NODE) continue; // never over a node
        clear(i);
        buf[LI.entry][i] = tail ? 1 : PACKET;
      }
    }
    // The attack under way.
    if (hit) {
      if (phase < 0) {
        // The packet over the page, from the visitor to the node, at a steady pace: its cells on
        // the page's grid, the head and the next dots, the rest the line's glyph, fading.
        const k = 1 + phase / hit.fly;
        const tx = rect.left + ((px[n] + 0.5) / W) * rect.width, ty = rect.top + ((py[n] + 0.5) / H) * rect.height;
        const [fx, fy] = hit.from;
        const dx = tx - fx, dy = ty - fy;
        const cells = Math.hypot(dx / CELL_W, dy / ROW_H) || 1;
        const g = Math.abs(dy / ROW_H) < Math.abs(dx / CELL_W) * 0.4 ? "─" : Math.abs(dx / CELL_W) < Math.abs(dy / ROW_H) * 0.4 ? "│" : (dx > 0) === (dy > 0) ? "╲" : "╱";
        shotCells.forEach((s, i) => {
          const kk = k - i / cells;
          if (kk < 0 || kk > 1) { if (!s.hidden) s.hidden = true; return; }
          const x = rect.left + Math.floor((fx + dx * kk - rect.left) / CELL_W) * CELL_W, y = rect.top + Math.floor((fy + dy * kk - rect.top) / ROW_H) * ROW_H;
          const ch = i === 0 ? "●" : i === 1 ? "∙" : g;
          if (s.textContent !== ch) s.textContent = ch;
          s.style.setProperty("transform", `translate(${x}px, ${y}px)`);
          if (s.hidden) s.hidden = false;
        });
      } else {
        for (const s of shotCells) if (!s.hidden) s.hidden = true;
      }
      if (phase >= T_SPREAD && phase < T_RING) {
        // The ring: over the near side from the node, its front the ramp's top in amber, then %,
        // then a short band of the surface's own characters in amber; on every near cell (a dark
        // facet gets a · at least), not at the limb, so it never traces the outline.
        const k = (phase - T_SPREAD) / (T_RING - T_SPREAD);
        const front = k * RING_REACH;
        for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
          const p = onShell(r, c);
          if (!p || p[2] < 0.15) continue;
          const i = r * W + c;
          const l = layerOf(i);
          if (l === LI.far || l === LI.attack || l === LI.respond || l === LI.threat) continue;
          const behind = front - angle(p, rv[n]);
          if (behind < 0 || behind > RING_BAND) continue;
          const own = l < 0 ? 0 : buf[l][i];
          const g = own >= DIAG_UP ? own : behind <= RING_WIDTH ? RAMP_TOP : behind <= RING_WIDTH * 2 ? RAMP_TOP - 1 : Math.max(1, own);
          clear(i);
          buf[LI.detect][i] = g;
        }
      }
      if (back > 0) {
        // The new node's pulse: a ring of its own, contracting onto it.
        const reach = back * 0.55;
        for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
          const p = onShell(r, c);
          if (!p) continue;
          const i = r * W + c;
          const l = layerOf(i);
          if (l < 0 || l === LI.far) continue;
          if (Math.abs(angle(p, rv[n]) - reach) > 0.07) continue;
          const own = buf[l][i];
          clear(i);
          buf[LI.respond][i] = own >= DIAG_UP ? own : Math.max(own, RAMP_LIT);
        }
      }
      if (phase >= T_END) { hit = null; real = sec + REST; if (pending) { attack(pending.node, pending.from); pending = null; } }
    }
    // The caption: the phase's word lit; the SIEM's lines typed as detection, response and the
    // record happen; after a round the link says where the real one is, for a while.
    const ph = !hit || phase < 0 ? -1 : phase < T_SPREAD ? 0 : phase < T_RING ? 1 : phase < T_BACK ? 2 : 3;
    if (ph !== shown) {
      shown = ph;
      capSpans.forEach((s, i) => s.classList.toggle("on", i === ph));
      if (ph === 1) { logLines.forEach((s) => { s.textContent = ""; }); log.classList.remove("ascii-orb__log--dim"); }
      if (ph === 1) typing.fill(null);
      if (ph >= 1 && hit) typing[ph - 1] = { at: sec, full: LOG[form][ph - 1].replace("{t}", clock(new Date())).replace(/\{p\}/g, hit.pod).replace("{q}", hit.next) };
    }
    typing.forEach((ty, j) => {
      if (!ty) return;
      const k = Math.min(ty.full.length, Math.floor((sec - ty.at) * TYPE_CPS));
      const s = ty.full.slice(0, k);
      if (logLines[j].textContent !== s) logLines[j].textContent = s;
      if (k >= ty.full.length) typing[j] = null;
    });
    if (real && sec >= real) { real = 0; log.classList.add("ascii-orb__log--dim"); }
    const say = !hit && real ? REAL[form] : CAPTION[form][0];
    if (link.textContent !== say) { link.textContent = say; cap.classList.toggle("ascii-orb__cap--real", !!(!hit && real)); }
    // Text out, one node a layer.
    for (let l = 0; l < LAYERS.length; l++) {
      const b = buf[l];
      let out = "";
      for (let r = 0; r < H; r++) {
        let row = "", end = 0;
        for (let c = 0; c < W; c++) { const g = b[r * W + c]; row += GLYPHS[g]; if (g) end = c + 1; }
        out += row.slice(0, end) + "\n";
      }
      (pres[l].firstChild as Text).data = out;
    }
    // The next attack of its own: on a node facing the viewer, from the visitor's side.
    if (!hit && !still && sec >= nextHit && !over) attack(null);
  }

  /** Where the light is wanted for a pointer at client (x, y): never from straight ahead, so the
   * terminator stays on the near side and the shell keeps its depth. */
  function aim(x: number, y: number): void {
    want[0] = Math.tanh(((x - (rect.left + rect.width / 2)) / rect.width) * 1.6) * 0.8;
    want[1] = Math.tanh(((rect.top + rect.height / 2 - y) / rect.height) * 1.6) * 0.6 + 0.2;
    want[2] = 0.7;
  }

  /** An attack on `node` (or on a node facing the viewer, at random), its packet from `from` in
   * client px: where the visitor's pointer last was, or the caption's link (a phone, or no pointer
   * yet). */
  function attack(node: number | null, from?: [number, number]): void {
    if (node === null) {
      const facing = VERTS.map((_, i) => i).filter((i) => rv[i][2] > 0.4);
      if (!facing.length) return;
      node = facing[Math.floor(Math.random() * facing.length)];
    }
    place();
    if (!from && !pointer) { const b = link.getBoundingClientRect(); from = [b.left + b.width / 2, b.top + b.height / 2]; }
    from ??= pointer!;
    const tx = rect.left + ((px[node] + 0.5) / W) * rect.width, ty = rect.top + ((py[node] + 0.5) / H) * rect.height;
    const cells = Math.hypot((tx - from[0]) / CELL_W, (ty - from[1]) / ROW_H);
    const fly = Math.max(FLIGHT_MIN, Math.min(FLIGHT_MAX, cells / FLIGHT_CPS));
    const now = (performance.now() - t0) / 1000;
    hit = { at: now + fly, node, from, fly, pod: hex4(), next: hex4() };
    nextHit = now + fly + T_END + REST + 2 + Math.random() * 4;
  }

  // ---------- rasterizing ----------
  /** A triangle's cells, each with its barycentric weights. */
  function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, put: (r: number, c: number, w0: number, w1: number, w2: number) => void): void {
    const minR = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxR = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    const minC = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxC = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-6) return;
    const inv = 1 / area;
    for (let r = minR; r <= maxR; r++) {
      const yy = r + 0.5;
      for (let c = minC; c <= maxC; c++) {
        const xx = c + 0.5;
        const w0 = ((x1 - xx) * (y2 - yy) - (x2 - xx) * (y1 - yy)) * inv;
        const w1 = ((x2 - xx) * (y0 - yy) - (x0 - xx) * (y2 - yy)) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) put(r, c, w0, w1, w2);
      }
    }
  }
  /** A line between two projected points, a cell at a time along its longer axis, with the glyph
   * of its run through that cell: ─ along a row, │ down a column, ╱ or ╲ where it changes both;
   * `s` is how far along the line the cell is (0 to 1), `k` which step. Neither end is drawn:
   * those are the nodes. */
  function line(x0: number, y0: number, x1: number, y1: number, put: (r: number, c: number, g: number, s: number, k: number) => void): void {
    const dx = x1 - x0, dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    const down = (dx > 0) === (dy > 0);
    let pr = Math.floor(y0), pc = Math.floor(x0);
    for (let s = 1; s < steps; s++) {
      const r = Math.floor(y0 + (dy * s) / steps), c = Math.floor(x0 + (dx * s) / steps);
      const nr = Math.floor(y0 + (dy * (s + 1)) / steps), nc = Math.floor(x0 + (dx * (s + 1)) / steps);
      const g = r === pr && r === nr ? HORIZ : c === pc && c === nc ? VERT : down ? DIAG_DOWN : DIAG_UP;
      if (r >= 0 && r < H && c >= 0 && c < W) put(r, c, g, s / steps, s);
      pr = r; pc = c;
    }
  }

  // ---------- the loop: 30 frames a second while on screen and in view; one frame when still ----------
  function tick(t: number): void {
    raf = 0;
    if (!on || !seen || held || document.hidden) return;
    if (t - last >= 1000 / FPS - 1) {
      last = t;
      performance.mark("orb:start");
      draw(t);
      performance.measure("orb", "orb:start");
    }
    raf = requestAnimationFrame(tick);
  }
  const start = (): void => { if (!raf && on && seen && !held && !document.hidden) raf = requestAnimationFrame(tick); };
  const hideShot = (): void => { for (const s of shotCells) if (!s.hidden) s.hidden = true; };
  const io = new IntersectionObserver((es) => { seen = es.some((e) => e.isIntersecting); if (seen) start(); else hideShot(); });
  io.observe(el);
  const onVisible = (): void => { if (document.hidden) hideShot(); else start(); };
  document.addEventListener("visibilitychange", onVisible);
  // The pause control: the visitor's own, over and above reduced motion. Time stands still with
  // it, and so does the field behind the page (terminal.css, html.ascii-held).
  const setHeld = (h: boolean): void => {
    if (h === held) return;
    held = h;
    pause.textContent = h ? "▶" : "‖";
    pause.setAttribute("aria-label", h ? "Play the animation" : "Pause the animation");
    pause.setAttribute("aria-pressed", h ? "true" : "false");
    document.documentElement.classList.toggle("ascii-held", h);
    if (h) heldAt = performance.now();
    else { t0 += performance.now() - heldAt; start(); }
  };
  pause.setAttribute("aria-label", "Pause the animation");
  pause.setAttribute("aria-pressed", "false");
  pause.textContent = "‖";
  pause.addEventListener("click", () => setHeld(!held));
  if (still) pause.hidden = true;
  // The light follows the pointer across the page, and a packet sets out from where it last was.
  const onMove = (e: PointerEvent): void => { if (e.pointerType === "mouse") pointer = [e.clientX, e.clientY]; };
  // A click on the shell is an attack on the node nearest it: from the pointer, pushed out past
  // the shell's edge along its way in, so the shot is seen to come; on a touch screen from the
  // caption's link.
  const onClick = (e: MouseEvent): void => {
    if (still) return;
    place();
    const c = ((e.clientX - rect.left) / rect.width) * W, r = ((e.clientY - rect.top) / rect.height) * H;
    let best = -1, bd = 9;
    for (let i = 0; i < VERTS.length; i++) { if (rv[i][2] < NEAR) continue; const d = Math.hypot((px[i] - c) / 2, py[i] - r); if (d < bd) { bd = d; best = i; } }
    setHeld(false);
    if (best < 0) return;
    let from: [number, number] | undefined;
    if (pointer) {
      const cxp = rect.left + rect.width / 2, cyp = rect.top + rect.height / 2;
      const dx = e.clientX - cxp, dy = e.clientY - cyp;
      const d = Math.hypot(dx / CELL_W, dy / ROW_H) || 1;
      const out = Math.max(0, 28 - d) + d;
      from = [cxp + (dx / d) * out, cyp + (dy / d) * out];
    }
    if (hit) pending = { node: best, from }; else attack(best, from);
  };
  scene.addEventListener("pointerenter", () => { over = true; });
  scene.addEventListener("pointerleave", () => { over = false; });
  addEventListener("pointermove", onMove, { passive: true });
  scene.addEventListener("click", onClick);
  addEventListener("scroll", place, { passive: true });
  /** The one still frame: the shell lit, the node nearest the viewer answered, the words that say so. */
  const stillFrame = (): void => {
    el.classList.add("ascii-orb--still");
    draw(performance.now());
    let best = 0;
    for (let i = 1; i < VERTS.length; i++) if (rv[i][2] > rv[best][2]) best = i;
    const pod = hex4(), next = hex4();
    hit = { at: (performance.now() - t0) / 1000 - T_CUT - 0.3, node: best, from: [0, 0], fly: 0, pod, next };
    draw(performance.now());
    hit = null;
    typing.fill(null);
    LOG[form].forEach((l, j) => { logLines[j].textContent = l.replace("{t}", clock(new Date())).replace(/\{p\}/g, pod).replace("{q}", next); });
    capSpans.forEach((s, i) => s.classList.toggle("on", i === 3));
  };
  let width = innerWidth;
  const onResize = (): void => { if (innerWidth === width) return; width = innerWidth; size(); if (still) stillFrame(); };
  addEventListener("resize", onResize);
  if (still) stillFrame(); else start();

  return () => {
    on = false;
    if (raf) cancelAnimationFrame(raf);
    io.disconnect();
    document.removeEventListener("visibilitychange", onVisible);
    removeEventListener("pointermove", onMove);
    removeEventListener("scroll", place);
    removeEventListener("resize", onResize);
    document.documentElement.classList.remove("ascii-held");
    el.remove();
    shot.remove();
    host.style.removeProperty("--orb-rows");
    host.style.removeProperty("--orb-cols");
    host.classList.remove("ascii-orb-side");
  };
}
