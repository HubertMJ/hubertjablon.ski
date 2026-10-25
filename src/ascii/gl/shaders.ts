// The display's one program (index.ts), WebGL2 GLSL: one triangle over the target (a strip of the
// page, or the viewport's overlay), and for each device pixel the cell it is in, read from the
// viewport layer (what is fixed on screen) or, where that is empty, from the document layer at the
// strip's offset; the cell's glyph from the atlas, or,
// for a light, the ramp glyph its brightness earns (denser the brighter, a sparse dither when faint);
// in the cell's colours, inverted where marked. Nothing is blurred or glowed: a cell is a glyph.

/** One triangle covering clip space, from gl_VertexID: no buffers. */
export const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1); gl_Position = vec4(p, 0., 1.); }`;

export const COMPOSE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uDocA, uDocFg, uDocBg;      // the document layer: glyph lo, glyph hi, flags, light; fg; bg
uniform sampler2D uViewA, uViewFg, uViewBg;   // the viewport layer, the same
uniform sampler2D uAtlas;
uniform vec2 uCell;        // device pixels per cell
uniform float uHeight;     // the canvas's height in device pixels
uniform float uScroll;     // the page's scroll, in device pixels
uniform int uAtlasCols;    // glyphs across the atlas
uniform int uBoldRow;      // the atlas row the bold glyphs start at
uniform float uAtlasRows;
uniform int uRampN;        // ramp glyphs, at indices 1..uRampN
uniform float uInk[24];    // each ramp glyph's coverage, lightest first
uniform vec3 uBg;
uniform float uOverlay;    // 1: drawing the viewport's layer alone, clear wherever it has nothing
uniform vec3 uField;       // the quiet field behind the page: the dot's glyph, the colon's, and its seed (0 0 0: none)
uniform vec3 uFieldCol;
out vec4 o;
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y)*p3.z); }
const int BOLD = 1, HAS_BG = 2, LIGHT = 4, INV = 8, FILL = 16;
void main(){
  // The pixel from the top, then its cell in the viewport and in the document.
  vec2 px = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  ivec2 vc = ivec2(floor(px/uCell));
  ivec2 dc = ivec2(vc.x, int(floor((px.y + uScroll)/uCell.y)));
  ivec4 va = ivec4(texelFetch(uViewA, vc, 0)*255. + .5);
  bool inView = (va.r | va.g) != 0 || (va.b & (HAS_BG | LIGHT)) != 0;
  // Where in its cell the pixel is: in the document's space for a document cell, so a page scrolled
  // by part of a cell shows that part of its glyphs.
  vec2 lc = inView ? fract(px/uCell) : fract(vec2(px.x, px.y + uScroll)/uCell);
  ivec4 a = inView ? va : ivec4(texelFetch(uDocA, dc, 0)*255. + .5);
  vec3 fg = inView ? texelFetch(uViewFg, vc, 0).rgb : texelFetch(uDocFg, dc, 0).rgb;
  vec3 bg = (a.b & HAS_BG) != 0 ? (inView ? texelFetch(uViewBg, vc, 0).rgb : texelFetch(uDocBg, dc, 0).rgb) : uBg;
  // A background the viewport layer gives (a popup's, a header's) covers the document under it even
  // where it has no glyph of its own: a fixed thing is in front of the page.
  if(!inView && (va.b & HAS_BG) != 0) bg = texelFetch(uViewBg, vc, 0).rgb;
  if(uOverlay > 0.5 && !inView && (va.b & HAS_BG) == 0){ o = vec4(0.); return; }
  // Inverted (the selection, the focus): a glyph in its background's colour on its own; an empty cell
  // the block's colour through.
  if((a.b & INV) != 0){
    if((a.r | a.g) != 0 || (a.b & LIGHT) != 0){ vec3 t = fg; fg = bg; bg = t; }
    else if((a.b & FILL) != 0) bg = inView ? texelFetch(uViewBg, vc, 0).rgb : texelFetch(uDocBg, dc, 0).rgb;
  }
  int g = a.r | (a.g << 8);
  float k = 1.;
  if((a.b & LIGHT) != 0){
    // A light: the ramp glyph nearest its brightness; the colour makes up the ink the glyph lacks or
    // has over, so steps between glyphs even out. Faint light is a sparse field: interleaved gradient
    // noise keeps a share of the cells that follows the brightness, with no visible grid.
    float v = float(a.a)/255.;
    const float th = 0.03;
    if(v > th){
      float x = pow((v - th)/(1. - th), 0.85)*float(uRampN);
      int b = int(min(floor(x), float(uRampN - 1)));
      float want = mix(uInk[0], uInk[uRampN - 1], x/float(uRampN));
      g = 1 + b; k = clamp(want/max(uInk[b], 0.02), 0.7, 1.4);
      const float th2 = 0.12;
      if(v < th2){
        float p = pow((v - th)/(th2 - th), 0.6);
        vec2 cf = vec2(dc);
        if(fract(52.9829189*fract(dot(cf, vec2(0.06711056, 0.00583715)))) > p) g = 0;
      }
    } else g = 0;
  }
  // An empty cell of the page: the field, a dot in a few cells in a hundred, faint, drifting with
  // the seed; never under a glyph, so no text loses contrast to it.
  if(g == 0 && !inView && (a.b & HAS_BG) == 0 && uField.x > 0.5){
    float h = h21(vec2(dc) + vec2(uField.z, floor(uField.z*0.37)));
    if(h < 0.055){ g = int(uField.x); fg = uFieldCol; }
    else if(h < 0.068){ g = int(uField.y); fg = uFieldCol; }
  }
  if(g == 0){ o = vec4(bg, 1.); return; }
  int row = g/uAtlasCols + ((a.b & BOLD) != 0 ? uBoldRow : 0), col = g - (g/uAtlasCols)*uAtlasCols;
  float m = texture(uAtlas, vec2((float(col) + lc.x)/float(uAtlasCols), (float(row) + lc.y)/uAtlasRows)).a;
  o = vec4(mix(bg, min(fg*k, vec3(1.)), m), 1.);
}`;

/** The fx program: what moves in a drawing (packets, a lit box's frame and fill, the cursor) drawn as
 * one quad per cell from a uniform array, no buffer and no texture but the atlas, into a clear canvas
 * over the drawing. A cell: (column, row, glyph*512 + bold*256 + light*255 (0..255), colour as
 * r*65536 + g*256 + b). Up to FX_MAX cells a draw. */
export const FX_MAX = 128;
export const FX_VERT = `#version 300 es
precision highp float;
uniform vec4 uFx[${FX_MAX}];
uniform vec2 uCell;       // device pixels per cell
uniform vec2 uSize;       // the canvas in device pixels
out vec2 vUv;
flat out int vGlyph;
flat out float vLum;
flat out vec3 vCol;
void main(){
  vec4 c = uFx[gl_InstanceID];
  int v = gl_VertexID;
  vec2 corner = vec2((v == 1 || v == 2 || v == 4) ? 1. : 0., (v == 2 || v == 4 || v == 5) ? 1. : 0.);
  vUv = corner;
  vec2 px = (c.xy + corner)*uCell;
  gl_Position = vec4(px.x/uSize.x*2. - 1., 1. - px.y/uSize.y*2., 0., 1.);
  int packed = int(c.z + .5);
  vGlyph = packed/512 + ((packed/256) % 2)*32768;
  vLum = float(packed % 256)/255.;
  int col = int(c.w + .5);
  vCol = vec3(float(col/65536), float((col/256) % 256), float(col % 256))/255.;
}`;
export const FX_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uAtlas;
uniform int uAtlasCols;
uniform int uBoldRow;
uniform float uAtlasRows;
uniform int uRampN;
uniform float uInk[24];
uniform vec3 uBg;
in vec2 vUv;
flat in int vGlyph;
flat in float vLum;
flat in vec3 vCol;
out vec4 o;
void main(){
  int g = vGlyph % 32768;
  bool bold = vGlyph >= 32768;
  float k = 1.;
  if(g == 0){
    // A light: the ramp glyph its brightness earns, as in the compose program.
    float v = vLum;
    const float th = 0.03;
    if(v > th){
      float x = pow((v - th)/(1. - th), 0.85)*float(uRampN);
      int b = int(min(floor(x), float(uRampN - 1)));
      float want = mix(uInk[0], uInk[uRampN - 1], x/float(uRampN));
      g = 1 + b; k = clamp(want/max(uInk[b], 0.02), 0.7, 1.4);
      const float th2 = 0.12;
      if(v < th2){
        float p = pow((v - th)/(th2 - th), 0.6);
        if(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy/4.), vec2(0.06711056, 0.00583715)))) > p) g = 0;
      }
    }
  }
  if(g == 0){ o = vec4(uBg, 1.); return; }
  int row = g/uAtlasCols + (bold ? uBoldRow : 0), col = g - (g/uAtlasCols)*uAtlasCols;
  float m = texture(uAtlas, vec2((float(col) + vUv.x)/float(uAtlasCols), (float(row) + vUv.y)/uAtlasRows)).a;
  o = vec4(mix(uBg, min(vCol*k, vec3(1.)), m), 1.);
}`;
