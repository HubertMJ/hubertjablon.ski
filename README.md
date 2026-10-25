# hubertjablon.ski

The site at https://hubertjablon.ski/: the landing page and the pages of projects that do not run
their own deployment.

| Path | What | Source |
|---|---|---|
| `/` | Landing page: intro, project cards, "The way in" diagram, About | `src/landing.html`, `src/landing.ts`, `src/diagram/` |
| `/cluster/`, `/cluster/api` | Self-defending cluster | [self-defending-portfolio](https://github.com/HubertMJ/self-defending-portfolio) |
| `/lab/` | Detection lab | [detection-lab](https://github.com/HubertMJ/detection-lab) |
| `/work/` | Systems from work, as mock-ups and descriptions | [work-mockups](https://github.com/HubertMJ/work-mockups) |

Assets live under `/site-assets/`, not `/assets/`: both images sit behind one hostname, and
`/assets/`, `/favicon.svg` and `/robots.txt` belong to the cluster page. The Gateway sends `/`
(exact) and `/site-assets/` here, `/lab/` and `/work/` to their own images, and everything else to
self-defending-portfolio.

The landing page sends old single-page links (`/#verify`, `/?mock=1`, ...) on to `/cluster/`.

The detection lab page lives in its own repository, [detection-lab](https://github.com/HubertMJ/detection-lab),
with its own deployed image; the Gateway serves `/lab/` from it. The landing page keeps the Detection
lab card and diagram node, which link to `/lab/`.

The `/work/` pages (the vLLM deployment manager mock-up, the git forge bridge and Flota) live in their
own repository too, [work-mockups](https://github.com/HubertMJ/work-mockups), with their own image; the
Gateway serves `/work/` from it. The landing page carries their three project cards and the Work
pages diagram node, which link under `/work/`.

## How a request reaches it

```mermaid
flowchart LR
    V([Visitor]) -- HTTPS --> CF["Cloudflare edge<br/>TLS · WAF"]
    CF -. tunnel, dialled out .-> CFD["cloudflared ×2<br/>k3s01, no inbound port"]
    CFD -- HTTPS --> GW{"Cilium Gateway<br/>routes by path"}
    GW -- "/ (exact), /site-assets/" --> SITE["ns site<br/>this repository's image"]
    SITE -- "/" --> HOME["This site<br/>the landing page"]
    GW -- "/lab/" --> LAB["Detection lab<br/>the detection-lab image"]
    GW -- "/work/" --> WORK["Work pages<br/>the work-mockups image"]
    GW -- "/cluster/ and every other path" --> HELLO["ns hello<br/>the cluster page"]
    GW -- "/cluster/api" --> API["ns portfolio-api"]
    classDef here fill:#e7f5ec,stroke:#2f855a;
    classDef other fill:#fdf0e6,stroke:#c05621;
    classDef lab fill:#f1e9fd,stroke:#7c3aed;
    classDef work fill:#fce8f1,stroke:#b8326e;
    class SITE,HOME here;
    class HELLO,API other;
    class LAB lab;
    class WORK work;
```

Green is this repository; orange is [self-defending-portfolio](https://github.com/HubertMJ/self-defending-portfolio),
which also holds the cluster manifests that run this image (`cluster/infra/site/`); violet is
[detection-lab](https://github.com/HubertMJ/detection-lab), which builds and runs the `/lab/` page's
own image; rose is [work-mockups](https://github.com/HubertMJ/work-mockups), which builds and runs the
`/work/` pages' image. The landing page draws the same path in its "The way in" section, from
`src/diagram/model.ts` at build time
(`scripts/build.mjs`): a dot runs each route in turn (not with reduced motion), and every box but
the page you are on opens its page. A unit test holds this diagram to the model's routes.

## From commit to running pod

```mermaid
flowchart LR
    C["push to main<br/>(or a pull request)"] --> E2E["e2e tests<br/>Playwright, read-only job"]
    E2E --> B["image build<br/>lint, unit tests, bundle"]
    B --> T["Trivy gate<br/>fixable CRITICAL/HIGH fail"]
    T --> SB["SPDX SBOM"] --> SIGN["cosign keyless<br/>sign + attest"]
    SIGN --> G[("GHCR<br/>hubertjablon.ski/site")]
    G -- "digest pinned in<br/>self-defending-portfolio" --> ARGO["Argo CD sync"]
    ARGO --> K{"Kyverno admission<br/>signature + SBOM by this<br/>repository's build-image.yml on main"}
    K --> POD["ns site<br/>PSS restricted, read-only root,<br/>uid 101, no egress"]
```

Pull requests stop after the e2e tests: only `main` builds, pushes and signs.

## Develop

```sh
npm ci --ignore-scripts
npm run lint && npm test       # typecheck, unit tests (vitest)
npm run build                  # dist/
npm run serve -- --port 4173   # static server for dist/
npm run test:e2e               # playwright (desktop + phone)
```

`PW_CHROMIUM_PATH` points Playwright at a preinstalled Chromium when the bundled one is missing.

## Rules the code keeps

- CSP `style-src 'self'` and Trusted Types: no inline styles or `innerHTML`; the DOM is built with
  `h()`/`replace()` from `src/lib/dom.ts`, dynamic sizes go through `style.setProperty`.
- The page never scrolls or jumps by itself; a click redraws only its own panel.
- `src/ascii/`, `src/node-panel/` and `src/console-hello/` are shared: the same files are copied into
  every repository that serves a page of the site (detection-lab, work-mockups). ASCII mode is DOM and
  CSS only: no canvas and no WebGL (a full-page WebGL display was tried and stuttered). On the landing
  page the mode is a TUI on one 8x16 character grid (`src/terminal/`, `src/ascii/tui.ts`): box-drawing
  frames, a 96-column measure, a CSS field behind it; in the diagram a journey is always under way
  (a packet from the visitor to a destination, each box lit as it is reached), moved by the
  compositor, and under reduced motion the route to the page stays lit instead;
  `test/e2e/ascii-landing.spec.ts` holds its layout, its motion and its cost.
  `test/unit/node-panel.test.ts` and `test/unit/console-hello.test.ts` pin the copies' fingerprints and
  compare a sibling checkout's copy byte for byte.
- The console greets whoever opens it (`src/console-hello`), once per page load, never under automation.

## Image

`Dockerfile` builds the bundle (lint, unit tests, build) and serves `dist/` from
nginx-unprivileged on :8080 with the headers in `security-headers.conf`.
`.github/workflows/build-image.yml` runs the e2e tests, then on `main` builds
`ghcr.io/hubertmj/hubertjablon.ski/site`, gates it with Trivy, attests an SPDX SBOM and signs it
keylessly with cosign.

The cluster side (the `site` namespace, its HTTPRoute, the Argo CD application and the Kyverno
rules that pin this workflow's identity) lives in self-defending-portfolio under
`cluster/infra/site/`. A new image reaches the cluster when its digest is committed there.
