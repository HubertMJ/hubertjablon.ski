// "The way in" (the landing page's map, across the top of its terminal): what a request passes on its
// way to each page, as data. scripts/build.mjs draws it into the page (layout.ts: a strip for a wide
// screen, the same folded in two rows for a phone); a unit test holds README.md's diagram to the same routes.

/** A box's colour: the path every request takes, this site's pages, the self-defending cluster's, the
 * detection lab's, the /work/ pages'. */
export type Role = "path" | "site" | "project" | "lab" | "work";

export interface Hop {
  id: string;
  label: string;
  sub?: string;
  /** The edge into this box from the one before it. */
  via?: string;
  /** Drawn dashed: the tunnel is dialled out from inside, not a port open to the internet. */
  tunnel?: boolean;
  zone: "internet" | "k3s";
  /** One sentence for ASCII mode's popup beside the box (data-tip). */
  tip: string;
}

export interface Destination {
  id: string;
  label: string;
  /** The repository it is built from (the box's small line). */
  repo: string;
  role: Exclude<Role, "path">;
  /** The path the Gateway routes here (the edge's label). */
  route: string;
  /** Where a click goes; none for the page the visitor is on. */
  href?: string;
  /** One sentence for ASCII mode's popup beside the box (data-tip). */
  tip: string;
}

/** Visitor to Gateway, in order. */
export const HOPS: Hop[] = [
  { id: "visitor", label: "Visitor", zone: "internet", tip: "You: every page here comes in the same way, over HTTPS to Cloudflare." },
  { id: "edge", label: "Cloudflare edge", sub: "TLS · WAF", via: "HTTPS", zone: "internet", tip: "Cloudflare terminates TLS and filters with its WAF; nothing reaches the cluster another way." },
  { id: "cloudflared", label: "cloudflared ×2", sub: "no inbound port", via: "tunnel", tunnel: true, zone: "k3s", tip: "The tunnel is dialled from inside the VM: nothing there listens for the internet." },
  { id: "gateway", label: "Cilium Gateway", sub: "routes by path", via: "HTTPS", zone: "k3s", tip: "Cilium's Gateway sends each path to the project that owns it." },
];

/** Where the Gateway sends each path, top to bottom. */
export const DESTINATIONS: Destination[] = [
  { id: "home", label: "This site", repo: "hubertjablon.ski", role: "site", route: "/", tip: "This page: its own repository, its own signed image and CI." },
  { id: "lab", label: "Detection lab", repo: "detection-lab", role: "lab", route: "/lab/", href: "/lab/", tip: "Four renamed copies of one program on an isolated VM: which rules still catch them?" },
  { id: "work", label: "Work pages", repo: "work-mockups", role: "work", route: "/work/", href: "/work/vllm/", tip: "Systems I built and run at work, as mock-ups and descriptions: their code isn't public." },
  { id: "cluster", label: "Self-defending cluster", repo: "self-defending-portfolio", role: "project", route: "/cluster/", href: "/cluster/", tip: "A hardened k3s cluster you can attack from your browser, and watch it answer." },
  { id: "api", label: "Cluster API", repo: "self-defending-portfolio", role: "project", route: "/cluster/api", href: "/cluster/#verify", tip: "The cluster's API: live posture, attack runs and the provenance of its images." },
];

export const ZONES = {
  internet: { title: "INTERNET", sub: "" },
  k3s: { title: "K3S01", sub: "one VM · Cilium · Argo CD from git", subNarrow: "one VM · Cilium" },
} as const;

export const TITLE = "How a request reaches this site";

/** The drawing in words, for a screen reader. */
export function describe(): string {
  const dests = DESTINATIONS.map((d) => `${d.route} to ${d.label.toLowerCase()} (repository ${d.repo})`);
  return (
    "A visitor reaches the Cloudflare edge over HTTPS; a Cloudflare Tunnel carries the request to two cloudflared " +
    "replicas inside the k3s01 VM, which opens no inbound port; the Cilium Gateway routes it by path: " +
    `${dests.join(", ")}. Every box opens its screen on this page.`
  );
}
