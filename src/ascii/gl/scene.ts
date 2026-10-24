// The scene the ASCII display shows: "the way in" as a room. The edge (Cloudflare) is a slab at the
// back, the tunnel a pipe from it to the gateway, and the four projects a row of boxes in front, each
// in its colour from the diagram; packets ride the pipes from the edge through the gateway to a
// project. Everything here is plain numbers, shared by the shader (which gets the geometry as GLSL
// constants, so there is one model) and by the frame (which places the packets), and tested as such.

export type Vec3 = [number, number, number];

export interface Node { id: string; pos: Vec3; size: Vec3; colour: Vec3 }

const rgb = (hex: string): Vec3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Vec3;

/** The projects, left to right as the landing page lists them: this site, the cluster, the lab, the work pages. */
export const PROJECTS: Node[] = [
  { id: "site", pos: [-3.6, 0.4, 2.2], size: [1.3, 0.4, 0.7], colour: rgb("#5ee0a4") },
  { id: "cluster", pos: [-1.2, 0.4, 2.2], size: [1.3, 0.4, 0.7], colour: rgb("#ef8a5f") },
  { id: "lab", pos: [1.2, 0.4, 2.2], size: [1.3, 0.4, 0.7], colour: rgb("#c08af2") },
  { id: "work", pos: [3.6, 0.4, 2.2], size: [1.3, 0.4, 0.7], colour: rgb("#f08bb4") },
];
export const EDGE: Node = { id: "edge", pos: [0, 0.6, -6.5], size: [3.4, 0.5, 0.25], colour: rgb("#6cb6ff") };
export const GATEWAY: Node = { id: "gateway", pos: [0, 0.5, -1.4], size: [0.9, 0.5, 0.5], colour: rgb("#9aa59c") };
export const NODES: Node[] = [EDGE, GATEWAY, ...PROJECTS];

/** The pipes: the tunnel from the edge to the gateway, then one from the gateway to each project. */
export const PIPES: [Vec3, Vec3][] = [
  [[0, 0.6, EDGE.pos[2] + EDGE.size[2]], [0, 0.5, GATEWAY.pos[2] - GATEWAY.size[2]]],
  ...PROJECTS.map((p): [Vec3, Vec3] => [[0, 0.5, GATEWAY.pos[2] + GATEWAY.size[2]], [p.pos[0], p.pos[1], p.pos[2] - p.size[2]]]),
];

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export interface Packet { pos: Vec3; colour: Vec3; /** 0 at the edge, 1 arriving */ t: number }

/** How many packets ride at once, and how long each takes from the edge to its project. */
export const PACKETS = 4;
export const RIDE_S = 3.2;

/** Where every packet is at time `t` (seconds). Each slot in turn leaves the edge every RIDE_S / PACKETS
 * seconds and heads for a project picked by its trip number, so the row lights up in a steady,
 * unhurried rotation; the two legs (tunnel, then the gateway's pipe) take their share of the ride by
 * length. Null while a slot is between trips (a short pause at the edge). */
export function packetsAt(t: number): (Packet | null)[] {
  const out: (Packet | null)[] = [];
  for (let i = 0; i < PACKETS; i++) {
    const phase = t / RIDE_S + i / PACKETS;
    const trip = Math.floor(phase), u = phase - trip;
    if (u > 0.92) { out.push(null); continue; }
    const project = PROJECTS[(trip * 3 + i) % PROJECTS.length];
    const [a, b] = PIPES[0], [c, d] = PIPES[1 + PROJECTS.indexOf(project)];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l2 = Math.hypot(d[0] - c[0], d[1] - c[1], d[2] - c[2]);
    const s = (u / 0.92) * (l1 + l2);
    const pos = s < l1 ? lerp(a, b, s / l1) : lerp(c, d, (s - l1) / l2);
    out.push({ pos, colour: s < l1 ? EDGE.colour : project.colour, t: u / 0.92 });
  }
  return out;
}

/** The camera: it circles the room slowly on its own, the page's scroll turns it further (a window
 * that looks round the room as the visitor reads down), and the pointer tilts it a little. On a
 * narrow screen (aspect under 1.15, a phone) it stands further back, so the row of projects fits. */
export function camera(t: number, scroll: number, pointer: [number, number], aspect = 1.6): { eye: Vec3; at: Vec3 } {
  const a = t * 0.04 + scroll * 0.0012 + pointer[0] * 0.08;
  const r = 8.6 * Math.min(1.6, Math.max(1, 1.15 / aspect)), h = 3.4 + pointer[1] * -0.5;
  return { eye: [Math.sin(a) * r, h, Math.cos(a) * r - 1.2], at: [0, 0.1, -1.2] };
}

/** The key light: it circles the other way, higher and slower, so the lit faces drift over time. */
export const keyLight = (t: number): Vec3 => [Math.cos(t * 0.11) * 7, 7, Math.sin(t * 0.11) * 7 - 2];

const f = (n: number): string => (Number.isInteger(n) ? `${n}.` : n.toFixed(4));
const v3 = (v: Vec3): string => `vec3(${v.map(f).join(",")})`;

/** The geometry as GLSL constants, spliced into the scene shader. */
export function glsl(): string {
  const lines = [
    `const int NN = ${NODES.length};`,
    `const vec3 NPOS[NN] = vec3[NN](${NODES.map((n) => v3(n.pos)).join(",")});`,
    `const vec3 NSIZE[NN] = vec3[NN](${NODES.map((n) => v3(n.size)).join(",")});`,
    `const vec3 NCOL[NN] = vec3[NN](${NODES.map((n) => v3(n.colour)).join(",")});`,
    `const int NP = ${PIPES.length};`,
    `const vec3 PA[NP] = vec3[NP](${PIPES.map(([a]) => v3(a)).join(",")});`,
    `const vec3 PB[NP] = vec3[NP](${PIPES.map(([, b]) => v3(b)).join(",")});`,
    `const int NPK = ${PACKETS};`,
  ];
  return lines.join("\n");
}
