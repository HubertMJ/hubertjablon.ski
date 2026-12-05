// Draws model.ts as the landing page's map (src/landing.html, the top of the terminal): a strip for a
// wide screen (the way in as one row, the Gateway's routes off a bus above it) and the same drawing
// folded in two rows for a phone (the way in, then the bus down to the routes). Markup as strings for
// scripts/build.mjs, so the page carries the map before any script runs and builds no DOM for it.
// Every box is a link to its screen on the page (#w-…); src/screens.ts marks the one showing and runs
// the dot of traffic to it along the box's data-route. Colours, fonts and the motion's switch live in
// the stylesheets: classes only here. ASCII mode (src/ascii) redraws both from this markup.

import { DESTINATIONS, HOPS, TITLE, ZONES, describe, type Destination, type Hop } from "./model";

type Pt = [number, number];
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Edge {
  pts: Pt[];
  label?: string;
  at?: Pt;
  anchor?: "start" | "middle" | "end";
  tunnel?: boolean;
  /** No arrowhead: the bus the routes drop from. */
  bare?: boolean;
}
export interface Drawing {
  view: "strip" | "fold" | "column";
  width: number;
  height: number;
  zones: { box?: Box; path?: string; title: string; sub: string; at: Pt }[];
  boxes: Map<string, Box>;
  /** The boxes drawn, in order (the fold leaves the Cluster API out: it is in "The way in" screen's list). */
  order: string[];
  edges: Edge[];
  /** Where the bus forks: a small dot. */
  joint: { at: Pt; r: number };
  /** Per box, the dot's route from the visitor to it. */
  routes: Map<string, string>;
  /** The route the dot runs along the way in (the path's boxes lit together). */
  chain: string;
}

/** Where each box opens, on this page. */
export const SCREEN: Record<string, string> = { visitor: "way", edge: "way", cloudflared: "way", gateway: "way", home: "home", lab: "lab", work: "work", cluster: "cluster", api: "cluster" };

/** The fold's short names and lines (it is 340 wide). */
const FOLD: Record<string, { label: string; sub?: string; aria: string }> = {
  visitor: { label: "Visitor", aria: "Visitor: how a request gets here" },
  edge: { label: "Cloudflare", aria: "Cloudflare edge: how a request gets here" },
  cloudflared: { label: "cloudflared", aria: "cloudflared, two replicas: how a request gets here" },
  gateway: { label: "Gateway", aria: "Cilium Gateway: how a request gets here" },
  home: { label: "This site", sub: "/", aria: "This site, Home" },
  lab: { label: "Lab", sub: "/lab/", aria: "Detection lab" },
  work: { label: "Work ×4", sub: "/work/", aria: "Work pages, four of them" },
  cluster: { label: "Cluster", sub: "/cluster/", aria: "Self-defending cluster" },
};

const cx = (b: Box) => b.x + b.w / 2;
const pathD = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${r1(x)} ${r1(y)}`).join(" ");

/** The strip: 1500 x 128. The path's four boxes in a row on the left; the Gateway's top joins a bus
 * across the top, and a labelled drop from it into each route's box: one line per route, from the
 * Gateway to its box. */
export function strip(): Drawing {
  const Y = 66, H = 52, MID = 92, BUS = 38;
  const boxes = new Map<string, Box>();
  const hopX: [number, number][] = [[18, 90], [158, 142], [376, 132], [558, 138]];
  HOPS.forEach((n, i) => boxes.set(n.id, { x: hopX[i][0], y: Y, w: hopX[i][1], h: H }));
  const destX: Record<string, [number, number]> = { home: [725, 118], lab: [862.5, 128], work: [1011, 120], cluster: [1151.5, 196], api: [1368, 120] };
  for (const d of DESTINATIONS) boxes.set(d.id, { x: destX[d.id][0], y: Y, w: destX[d.id][1], h: H });
  const edges: Edge[] = [];
  for (let i = 1; i < HOPS.length; i++) {
    const a = boxes.get(HOPS[i - 1].id) as Box, b = boxes.get(HOPS[i].id) as Box;
    const x0 = a.x + a.w, x1 = b.x - 2;
    edges.push({ pts: [[x0, MID], [x1, MID]], label: HOPS[i].via, at: [(x0 + x1) / 2 + 1, MID - 11], anchor: "middle", tunnel: HOPS[i].tunnel });
  }
  const gw = boxes.get("gateway") as Box, gx = cx(gw);
  const last = DESTINATIONS[DESTINATIONS.length - 1];
  const routes = new Map<string, string>();
  const chain = pathD([[cx(boxes.get("visitor") as Box), MID], [gx, MID]]);
  for (const n of HOPS) routes.set(n.id, chain);
  for (const d of DESTINATIONS) {
    const x = cx(boxes.get(d.id) as Box);
    const end = d.id === last.id;
    // From the Gateway every time (the routes share the bus, drawn over each other): a line that
    // leaves a box and reaches one, so ASCII mode can follow a route box to box.
    edges.push({ pts: [[gx, Y], [gx, BUS], [x, BUS], [x, Y - 2]], label: d.route, at: [end ? x - 8 : x + 8, 56], anchor: end ? "end" : "start" });
    routes.set(d.id, `${chain} L${r1(gx)} ${Y} L${r1(gx)} ${BUS} L${r1(x)} ${BUS} L${r1(x)} ${Y}`);
  }
  return {
    view: "strip",
    width: 1500,
    height: 128,
    zones: [
      { box: { x: 6, y: 6, w: 300, h: 116 }, title: ZONES.internet.title, sub: ZONES.internet.sub, at: [18, 26] },
      { box: { x: 352, y: 6, w: 1142, h: 116 }, title: ZONES.k3s.title, sub: ZONES.k3s.sub, at: [364, 26] },
    ],
    boxes,
    order: [...HOPS.map((n) => n.id), ...DESTINATIONS.map((d) => d.id)],
    edges,
    joint: { at: [gx, BUS], r: 2.5 },
    routes,
    chain,
  };
}

/** The fold: 340 x 126. The way in on the first row (INTERNET, then K3S01 from cloudflared on); the
 * Gateway's bus turns down and left under it, and drops into four route boxes on the second row. */
export function fold(): Drawing {
  const boxes = new Map<string, Box>();
  const hopX: [number, number][] = [[6, 58], [70, 77], [161, 83], [256, 74]];
  HOPS.forEach((n, i) => boxes.set(n.id, { x: hopX[i][0], y: 20, w: hopX[i][1], h: 28 }));
  const destX: Record<string, number> = { home: 10, lab: 92, work: 174, cluster: 256 };
  for (const id of Object.keys(destX)) boxes.set(id, { x: destX[id], y: 77, w: 74, h: 40 });
  const edges: Edge[] = [];
  for (let i = 1; i < HOPS.length; i++) {
    const a = boxes.get(HOPS[i - 1].id) as Box, b = boxes.get(HOPS[i].id) as Box;
    edges.push({ pts: [[a.x + a.w, 34], [b.x, 34]], tunnel: HOPS[i].tunnel, bare: true });
  }
  const gx = cx(boxes.get("gateway") as Box), BUS = 65;
  // Plain lines, no arrowheads: at this size a head would be most of the line (the way is plain from the layout).
  // One line per route, each from the Gateway (they share the bus, drawn over each other).
  edges.push({ pts: [[gx, 48], [gx, 77]], bare: true });
  for (const id of ["home", "lab", "work"]) { const x = cx(boxes.get(id) as Box); edges.push({ pts: [[gx, 48], [gx, BUS], [x, BUS], [x, 77]], bare: true }); }
  const chain = pathD([[cx(boxes.get("visitor") as Box), 34], [gx, 34]]);
  // (the dot runs from the visitor's middle; the visitor's box is 6..64)
  const routes = new Map<string, string>();
  for (const n of HOPS) routes.set(n.id, chain);
  for (const id of ["home", "lab", "work"]) { const x = cx(boxes.get(id) as Box); routes.set(id, `${chain} L${r1(gx)} ${BUS} L${r1(x)} ${BUS} L${r1(x)} 77`); }
  routes.set("cluster", `${chain} L${r1(gx)} 77`);
  return {
    view: "fold",
    width: 340,
    height: 126,
    zones: [
      { box: { x: 2, y: 2, w: 150, h: 52 }, title: ZONES.internet.title, sub: ZONES.internet.sub, at: [10, 14] },
      // K3S01 holds the row's right part and the whole second row: one outline round both.
      { path: "M165 2 H331 Q338 2 338 9 V117 Q338 124 331 124 H9 Q2 124 2 117 V67 Q2 60 9 60 H151 Q158 60 158 53 V9 Q158 2 165 2 Z", title: ZONES.k3s.title, sub: "one VM", at: [166, 14] },
    ],
    boxes,
    order: [...HOPS.map((n) => n.id), "home", "lab", "work", "cluster"],
    edges,
    joint: { at: [gx, BUS], r: 2 },
    routes,
    chain,
  };
}

/** The column: 360 x 816, the old landing page's phone drawing, kept for ASCII mode under 1280 px
 * (src/terminal/terminal.css), where the fold is too small for a grid of 8 px cells: the way in down
 * the right, the Gateway's routes off a trunk down the left. Not shown in the normal look. */
export function column(): Drawing {
  const boxes = new Map<string, Box>();
  const x = 120, w = 220, h = 52;
  const internet: Box = { x: 8, y: 8, w: 344, h: 188 };
  const k3s: Box = { x: 8, y: 232, w: 344, h: 576 };
  const ys: Record<string, number> = { visitor: 40, edge: 128, cloudflared: 272, gateway: 360, home: 444, lab: 518, work: 592, cluster: 666, api: 740 };
  for (const [id, y] of Object.entries(ys)) boxes.set(id, { x, y, w, h });
  const edges: Edge[] = [];
  for (let i = 1; i < HOPS.length; i++) {
    const a = boxes.get(HOPS[i - 1].id) as Box, b = boxes.get(HOPS[i].id) as Box;
    const y0 = a.y + a.h, y1 = b.y - 2;
    edges.push({ pts: [[cx(a), y0], [cx(a), y1]], label: HOPS[i].via, at: [cx(a) + 8, (y0 + y1) / 2 + 4], anchor: "start", tunnel: HOPS[i].tunnel });
  }
  const gw = boxes.get("gateway") as Box, gy = gw.y + h / 2, trunk = 20;
  const chain = pathD([[cx(boxes.get("visitor") as Box), 40 + h / 2], [cx(gw), gy]]);
  const routes = new Map<string, string>();
  for (const n of HOPS) routes.set(n.id, chain);
  for (const d of DESTINATIONS) {
    const b = boxes.get(d.id) as Box, y = b.y + h / 2;
    edges.push({ pts: [[gw.x, gy], [trunk, gy], [trunk, y], [b.x - 2, y]], label: d.route, at: [(trunk + b.x - 2 - 11) / 2, y - 8], anchor: "middle" });
    routes.set(d.id, `${chain} L${r1(gw.x)} ${r1(gy)} L${trunk} ${r1(gy)} L${trunk} ${r1(y)} L${r1(b.x)} ${r1(y)}`);
  }
  return {
    view: "column",
    width: 360,
    height: 816,
    zones: [
      { box: internet, title: ZONES.internet.title, sub: ZONES.internet.sub, at: [20, 28] },
      { box: k3s, title: ZONES.k3s.title, sub: ZONES.k3s.subNarrow, at: [20, 252] },
    ],
    boxes,
    order: [...HOPS.map((n) => n.id), ...DESTINATIONS.map((d) => d.id)],
    edges,
    joint: { at: [trunk, gy], r: 2 },
    routes,
    chain,
  };
}

// ---------- markup ----------

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);
function r1(n: number): string {
  return String(Math.round(n * 10) / 10);
}
type Attrs = Record<string, string | number | undefined>;
function el(tag: string, attrs: Attrs, ...children: string[]): string {
  const a = Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${esc(typeof v === "number" ? r1(v) : String(v))}"`)
    .join("");
  return children.length ? `<${tag}${a}>${children.join("")}</${tag}>` : `<${tag}${a}/>`;
}
const text = (cls: string, x: number, y: number, s: string, extra: Attrs = {}) => el("text", { class: cls, x, y, ...extra }, esc(s));

function edgeMarkup(e: Edge, marker: string): string {
  const path = el("path", { class: e.tunnel ? "em-edge em-edge--tunnel" : "em-edge", d: pathD(e.pts), "marker-end": e.bare ? undefined : `url(#${marker})` });
  return path + (e.label && e.at ? text("em-edge-label", e.at[0], e.at[1], e.label, { "text-anchor": e.anchor }) : "");
}

/** A box: a link to its screen around its group. data-node on both: the link is the node (src/screens.ts,
 * ASCII mode's click), the group lets ASCII mode find the drawing (it looks for g[data-node]). */
function boxMarkup(dr: Drawing, id: string): string {
  const b = dr.boxes.get(id) as Box;
  const hop: Hop | undefined = HOPS.find((n) => n.id === id);
  const dest: Destination | undefined = DESTINATIONS.find((d) => d.id === id);
  const role = hop ? "path" : (dest as Destination).role;
  const tip = (hop ?? dest)?.tip;
  const strip = dr.view !== "fold";
  const label = strip ? (hop?.label ?? dest?.label ?? id) : FOLD[id].label;
  const sub = strip ? (hop?.sub ?? (id === "api" ? "same repository" : dest?.repo)) : FOLD[id].sub;
  const x = cx(b);
  const words = strip
    ? sub ? text("em-label", x, b.y + 21, label) + text("em-sub", x, b.y + 39, sub) : text("em-label", x, b.y + 31, label)
    : sub ? text("em-label", x, b.y + 17, label) + text("em-sub", x, b.y + 31, sub) : text("em-label", x, b.y + 18, label);
  // The dot that says "here" sits in the top right corner (not on the strip's path, where it would
  // crowd the words; styles hide it there).
  const here = strip || !hop ? el("circle", { class: "em-here", cx: b.x + b.w - (strip ? 8 : 7), cy: b.y + (strip ? 8 : 7), r: strip ? 3.5 : 2.5 }) : "";
  const g = el("g", { class: `em-node em-${role}`, "data-node": id }, el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: strip ? 7 : 6 }), words, here);
  return el("a", { class: "em-link", href: `#w-${SCREEN[id]}`, "data-node": id, "data-route": dr.routes.get(id), "data-tip": tip, "aria-label": strip ? undefined : FOLD[id].aria }, g);
}

/** One drawing as an inline <svg>. */
export function svg(dr: Drawing): string {
  const p = { strip: "ems", fold: "emf", column: "emc" }[dr.view];
  const marker = `${p}-arrow`;
  const zones = dr.zones.map((z) =>
    el("g", { class: "em-zone" }, z.box ? el("rect", { x: z.box.x, y: z.box.y, width: z.box.w, height: z.box.h, rx: dr.view === "fold" ? 7 : 9 }) : el("path", { d: z.path }), el("text", { class: "em-zone-title", x: z.at[0], y: z.at[1] }, esc(z.title), z.sub ? el("tspan", { class: "em-zone-sub" }, esc(` ${z.sub}`)) : "")),
  );
  const size = dr.view === "fold" ? 4 : 7;
  return el(
    "svg",
    { class: `entry-map entry-map--${{ strip: "strip", fold: "mini", column: "narrow" }[dr.view]}`, viewBox: `0 0 ${dr.width} ${dr.height}`, role: "group", "aria-labelledby": `${p}-title ${p}-desc`, "data-chain": dr.chain },
    el("title", { id: `${p}-title` }, esc(TITLE)),
    el("desc", { id: `${p}-desc` }, esc(describe())),
    el("defs", {}, el("marker", { id: marker, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: size, markerHeight: size, orient: "auto-start-reverse" }, el("path", { class: "em-arrowhead", d: "M0,0 L10,5 L0,10 z" }))),
    ...zones,
    ...dr.edges.map((e) => edgeMarkup(e, marker)),
    el("circle", { class: "em-joint", cx: dr.joint.at[0], cy: dr.joint.at[1], r: dr.joint.r }),
    // Above the edges, under the boxes: the dot sinks into the box it runs to.
    el("g", { class: "em-traffic", "aria-hidden": "true" }, el("circle", { class: "em-dot", r: dr.view === "fold" ? 3.5 : 4 })),
    ...dr.order.map((id) => boxMarkup(dr, id)),
  );
}
