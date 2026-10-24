// The three programs of the ASCII display (index.ts), WebGL2 GLSL. Each draws one triangle over its
// target; the fragment shaders do the work:
//
//   scene    one fragment per CELL: the room ray-marched (signed distance fields), lit, tone-mapped
//   cell     one fragment per cell: that cell's light read into a glyph (its brightness picks one from
//            the ramp, a strong edge picks a line glyph), and its colour
//   compose  one fragment per device PIXEL: the glyph's shape from the atlas, in the cell's colour,
//            over the page's background with the scene's own blurred light as a glow
//
// So the costly part (marching rays) runs at the character grid's resolution, some thousands of
// fragments, and the full-resolution pass is a texture lookup. The pipeline is gcdatlas.com's, written
// here from scratch for this room.

import { glsl as geometry } from "./scene";

/** One triangle covering clip space, from gl_VertexID: no buffers. */
export const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1); gl_Position = vec4(p, 0., 1.); }`;

export const SCENE = `#version 300 es
precision highp float;
uniform vec2 uGrid;      // cells across and down
uniform float uAspect;   // the display's width over its height, in CSS px
uniform float uTime;
uniform vec3 uEye, uAt, uKey;
uniform vec3 uPointer;   // pointer in clip space (x, y) and whether it is on the page (z)
${geometry()}
uniform vec4 uPk[NPK];   // packets: position and whether riding
uniform vec3 uPkCol[NPK];
out vec4 o;
const vec3 PIPE_COL = vec3(0.30, 0.52, 0.70);

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0., 1.); return length(pa - ba*h) - r; }

// The room: the floor, the nodes (rounded boxes), the pipes and the packets. id says which was hit.
float map(vec3 p, out int id){
  float d = p.y; id = -1;
  for(int i = 0; i < NN; i++){ float b = sdBox(p - NPOS[i], NSIZE[i]) - 0.04; if(b < d){ d = b; id = i; } }
  for(int i = 0; i < NP; i++){ float c = sdCap(p, PA[i], PB[i], 0.07); if(c < d){ d = c; id = 100 + i; } }
  for(int i = 0; i < NPK; i++){ if(uPk[i].w > 0.5){ float s = length(p - uPk[i].xyz) - 0.12; if(s < d){ d = s; id = 200 + i; } } }
  return d;
}
float mapD(vec3 p){ int id; return map(p, id); }
vec3 normalAt(vec3 p){
  const vec2 e = vec2(0.002, -0.002);
  return normalize(e.xyy*mapD(p + e.xyy) + e.yyx*mapD(p + e.yyx) + e.yxy*mapD(p + e.yxy) + e.xxx*mapD(p + e.xxx));
}
// How much of the key light reaches p: a soft shadow, a few steps toward it.
float shadow(vec3 p, vec3 l){
  vec3 d = normalize(l - p); float t = 0.08, k = 1., far = length(l - p);
  for(int i = 0; i < 20 && t < far; i++){ float h = mapD(p + d*t); if(h < 0.002) return 0.; k = min(k, 10.*h/t); t += clamp(h, 0.05, 0.6); }
  return clamp(k, 0., 1.);
}
// A ray from the eye through clip-space point c (the camera's basis from uEye and uAt).
vec3 ray(vec2 c){
  vec3 f = normalize(uAt - uEye), r = normalize(cross(f, vec3(0., 1., 0.))), u = cross(r, f);
  return normalize(f*1.6 + r*c.x*uAspect + u*c.y);
}
// A point light at l with colour c: Lambert, with a rim toward the eye, falling off with distance.
vec3 light(vec3 p, vec3 n, vec3 l, vec3 c, float range){
  vec3 d = l - p; float dist = length(d); d /= dist;
  float lam = max(dot(n, d), 0.), fall = range*range/(range*range + dist*dist);
  return c*lam*fall;
}

void main(){
  vec2 c = (gl_FragCoord.xy/uGrid)*2. - 1.;
  vec3 rd = ray(c), p = uEye;
  float t = 0.; int id = -1; bool hit = false;
  for(int i = 0; i < 72; i++){
    float d = map(p, id);
    if(d < 0.004*max(t, 1.)){ hit = true; break; }
    t += d; p = uEye + rd*t;
    if(t > 40.) break;
  }
  if(!hit){ o = vec4(0., 0., 0., 0.); return; }
  vec3 n = normalAt(p);
  // What was hit: its own colour and glow.
  vec3 alb = vec3(0.16, 0.19, 0.17), emit = vec3(0.);
  if(id == -1){
    // The floor: plain, so what is written on it is the light that falls there and nothing else.
    alb = vec3(0.13, 0.15, 0.14);
  } else if(id < 100){ alb = NCOL[id]*0.55; emit = NCOL[id]*0.05; }
  else if(id < 200){ alb = PIPE_COL*0.6; }
  else { vec3 k = uPkCol[id - 200]; alb = k; emit = k*2.2; }
  // The key light, with its shadow; the pointer's light, a green pool under the pointer, where its
  // ray meets a plane a little above the floor; and each packet lights what it passes.
  vec3 col = alb*(0.07 + 0.09*max(n.y, 0.)) + emit;
  col += alb*light(p, n, uKey, vec3(1.0, 0.96, 0.88)*1.9, 7.)*(0.25 + 0.75*shadow(p, uKey));
  if(uPointer.z > 0.5){
    vec3 pr = ray(uPointer.xy); float pt = (1.4 - uEye.y)/pr.y;
    if(pt > 0.) col += alb*light(p, n, uEye + pr*pt, vec3(0.49, 0.88, 0.56)*1.6, 2.2);
  }
  for(int i = 0; i < NPK; i++) if(uPk[i].w > 0.5 && id != 200 + i) col += alb*light(p, n, uPk[i].xyz + n*0.1, uPkCol[i]*2.4, 0.9);
  // The far end of the room falls into the dark.
  col *= exp(-0.02*t);
  // Tone-mapped here: the scene texture is 8 bits a channel. Alpha says what the cell is on (a thing
  // in the room, or the floor), for the cell pass to draw edges on things only.
  o = vec4(1. - exp(-col*1.35), id == -1 ? 0.5 : 1.);
}`;

export const CELL = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uGrid;
uniform int uN;            // glyphs in the ramp (then four line glyphs follow in the atlas)
uniform float uInk[24];    // each ramp glyph's coverage, 0..1, lightest first
out vec4 o;
float lum(vec3 t){ return max(dot(t, vec3(.2126, .7152, .0722)), max(t.r, max(t.g, t.b))*.6); }
float lumAt(vec2 c){ return lum(texelFetch(uScene, ivec2(clamp(c, vec2(0.), uGrid - 1.)), 0).rgb); }
void main(){
  vec2 c = floor(gl_FragCoord.xy);
  vec4 s = texelFetch(uScene, ivec2(c), 0);
  float v = lum(s.rgb);
  const float th = 0.035;
  float g = 255., k = 1.;
  if(v > th){
    // The ramp glyph whose ink is nearest this brightness; the colour then makes up the difference
    // between the ink the glyph has and the ink the brightness wants, so steps between glyphs even out.
    float x = pow((v - th)/(1. - th), 0.85)*float(uN);
    int b = int(min(floor(x), float(uN - 1)));
    float want = mix(uInk[0], uInk[uN - 1], x/float(uN));
    g = float(b); k = clamp(want/max(uInk[b], 0.02), 0.7, 1.5);
    // Faint light is a sparse field rather than a carpet: interleaved gradient noise keeps a share of
    // the cells that follows the brightness, evenly and without shimmer.
    const float th2 = 0.12;
    if(v < th2){
      float p = pow((v - th)/(th2 - th), 0.6);
      if(fract(52.9829189*fract(dot(c, vec2(0.06711056, 0.00583715)))) > p) g = 255.;
    }
  }
  // Edges: on a thing in the room (not the floor, whose light grades steeply toward the horizon),
  // where the brightness turns sharply, a line glyph along the edge instead of a ramp glyph.
  if(s.a > 0.75 && v > 0.05 && v < 0.95){
    float l00 = lumAt(c + vec2(-1, -1)), l10 = lumAt(c + vec2(0, -1)), l20 = lumAt(c + vec2(1, -1));
    float l01 = lumAt(c + vec2(-1, 0)), l21 = lumAt(c + vec2(1, 0));
    float l02 = lumAt(c + vec2(-1, 1)), l12 = lumAt(c + vec2(0, 1)), l22 = lumAt(c + vec2(1, 1));
    float gx = (l20 + 2.*l21 + l22) - (l00 + 2.*l01 + l02);
    float gy = (l02 + 2.*l12 + l22) - (l00 + 2.*l10 + l20);
    float G = length(vec2(gx, gy));
    if(G > 0.7){
      float ang = mod(atan(gy, gx) + 1.5707963, 3.14159265);
      g = float(uN) + mod(floor(ang/0.7853982 + 0.5), 4.); k = 1.;
    }
  }
  float mx = max(s.r, max(s.g, s.b));
  vec3 col = s.rgb/max(mx, 1e-4)*(0.3 + 0.7*sqrt(mx));
  col = mix(col, vec3(1.), smoothstep(0.8, 1., v)*0.3);
  col *= clamp(k, 0.7, min(1.5, 1./max(col.r, max(col.g, max(col.b, 1e-4)))));
  o = vec4(col, g/255.);
}`;

export const COMPOSE = `#version 300 es
precision highp float;
uniform sampler2D uCells, uAtlas, uScene;
uniform vec2 uCell;        // device pixels per cell
uniform vec2 uGrid;
uniform float uAtlasN;     // glyphs across the atlas
uniform vec3 uBg;
uniform float uGlow;
out vec4 o;
void main(){
  vec2 cf = gl_FragCoord.xy/uCell, ci = floor(cf), lc = cf - ci;
  vec4 cd = texelFetch(uCells, ivec2(ci), 0);
  float gi = floor(cd.a*255. + .5);
  // The scene texture, sampled between its texels: a blur for free, the glyphs' halo.
  vec3 glow = texture(uScene, cf/uGrid).rgb*uGlow;
  if(gi > 254.5){ o = vec4(uBg + glow, 1.); return; }
  // The atlas is drawn top-down; the fragment's y runs up.
  float m = texture(uAtlas, vec2((gi + lc.x)/uAtlasN, 1. - lc.y)).a;
  o = vec4(uBg + glow*(1. - 0.6*m) + cd.rgb*m, 1.);
}`;
