/**
 * Video treatments — one creative finish over the Director's finished reel.
 * The reel texture is already cut, pushed-in and levelled (pack-reel.ts). This world draws that picture into
 * an off-screen texture, then finishes it: sliced into panels (Triptych, Bento, Collage, Colored Frame) or passed
 * through a shader (Fisheye, Film Grain, Broken Screen), exposed twice (Double Exposure), or caught on the beat (Stutter). The lyrics are drawn on top so they
 * stay readable, except under Fisheye, where they sit in the black below the lens and pass behind it, and Colored
 * Frame, where they sit on the solid colour above and below the video. Preview and cloud render share this code.
 */
import { BlurFilter, Container, Graphics, Rectangle, RenderTexture, Sprite, Texture, type Filter, type Renderer } from 'pixi.js';
import { HEIGHT, WIDTH } from './composition';
import { analyzeTexture, typeColours } from './pack-palette';
import type { PackSceneInput } from './pack-copy';
import { createTypeLayer, type TimedWord, type TypeFrame } from './pack-type';
import type { TreatmentId } from './treatment-deal';
import { FRAME_UV, makeFilter } from './treatment-filter';
import { createTypewriterPage } from './pack-typewriter';
import { createScreenshotChat } from './pack-screenshot';
import { BROKEN, BROKEN_LOOK, brokenBlocks, brokenHitsMs, brokenStage } from './pack-broken';
import { stutterAt, stutterKick, stutterSourceMs } from './pack-stutter';

export type TreatmentWorld = {
  root: Container;
  update(input: PackSceneInput, renderer: Renderer): void;
  destroy(): void;
};

/**
 * A real lens: inside a circle (radius `uRadius`, a share of the frame's width) the picture bulges, magnified in the
 * middle and squeezed at the rim (tan mapping, `uBend` radians), with a dark rim; outside the circle is clear so the
 * black shows.
 */
const FISHEYE = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uBend;
uniform float uRadius;
uniform float uReach;
uniform float uAspect;
uniform float uCentreY;
${FRAME_UV}
void main(void) {
  vec2 m = frameMax();
  vec2 n = vTextureCoord / m;
  vec2 p = (n - vec2(0.5, uCentreY)) * vec2(1.0, uAspect);
  float radius = 0.5 * uRadius;
  float rn = length(p) / radius;
  if (rn > 1.0) { finalColor = vec4(0.0); return; }
  float rs = tan(rn * uBend) / tan(uBend) * uReach;
  vec2 dir = rn > 0.0 ? p / length(p) : vec2(0.0);
  vec2 s = dir * rs / vec2(1.0, uAspect) + vec2(0.5, 0.45);
  vec4 colour = texture(uTexture, mirrored(s) * m);
  float rim = smoothstep(0.72, 1.0, rn);
  colour.rgb *= 1.0 - 0.75 * rim;
  float edge = 1.0 - smoothstep(0.985, 1.0, rn);
  finalColor = vec4(colour.rgb, 1.0) * edge;
}
`;

/** Old film: a little grain the size of `uSize` pixels, faded warm colour (`uSepia`), lifted blacks (`uFade`), vignette, flicker, scratches and halation. */
const GRAIN = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uTime;
uniform float uAmount;
uniform float uSize;
uniform float uFlicker;
uniform float uScratch;
uniform float uHalation;
uniform float uSepia;
uniform float uFade;
uniform float uEnergy;
uniform float uAspect;
${FRAME_UV}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float clump(vec2 p, float frame) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 o = frame * vec2(17.0, 31.0);
  return mix(mix(hash(i + o), hash(i + vec2(1.0, 0.0) + o), f.x), mix(hash(i + vec2(0.0, 1.0) + o), hash(i + vec2(1.0, 1.0) + o), f.x), f.y);
}
void main(void) {
  vec2 m = frameMax();
  vec2 n = vTextureCoord / m;
  float frame = floor(uTime * 24.0);
  vec2 weave = vec2(hash(vec2(frame, 1.0)) - 0.5, hash(vec2(frame, 2.0)) - 0.5) * 0.0025 * (uAmount * 6.0);
  vec4 colour = texture(uTexture, (n + weave) * m);
  if (uHalation > 0.0) {
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec2 o = vec2(cos(a), sin(a) / uAspect) * 0.012;
      vec3 c = texture(uTexture, clamp(n + o, 0.0, 1.0) * m).rgb;
      glow += max(c - 0.62, 0.0);
    }
    colour.rgb += glow / 8.0 * vec3(1.6, 0.45, 0.25) * uHalation * 3.0;
  }
  float luma = dot(colour.rgb, vec3(0.299, 0.587, 0.114));
  // Grain in soft clumps of two sizes, so it survives the card being shown small and the video being compressed.
  vec2 px = n * vec2(1080.0, 1920.0);
  float g = (clump(px / uSize, frame) * 0.65 + clump(px / (uSize * 2.6), frame + 0.5) * 0.35) - 0.5;
  float mid = 1.0 - abs(luma - 0.5) * 1.2;
  colour.rgb += g * uAmount * (0.85 + 0.4 * mid) * (0.85 + 0.3 * uEnergy);
  vec3 sepia = vec3(luma) * vec3(1.07, 0.95, 0.78);
  colour.rgb = mix(colour.rgb, sepia, uSepia);
  colour.rgb = uFade + colour.rgb * (1.0 - uFade * 1.4);
  colour.rgb *= vec3(1.05, 1.0, 0.9);
  colour.rgb *= 1.0 + (hash(vec2(frame, 7.0)) - 0.5) * uFlicker;
  if (uScratch > 0.0) {
    // Scratches on the print: each stays a second or more, drifts a little, and is broken along its length.
    for (int i = 0; i < 3; i++) {
      float lane = float(i);
      float span = 30.0 + lane * 14.0;
      float life = floor((frame + lane * 9.0) / span);
      if (hash(vec2(life, 41.0 + lane)) > 0.78) continue;
      float x = 0.08 + 0.84 * hash(vec2(life, 23.0 + lane)) + sin(uTime * (0.7 + lane * 0.4) + lane * 2.1) * 0.004;
      float width = (2.2 + 1.8 * hash(vec2(life, 29.0 + lane))) / 1080.0;
      float core = 1.0 - smoothstep(width * 0.35, width, abs(n.x - x + (hash(vec2(floor(n.y * 90.0), frame)) - 0.5) * 0.0006));
      float broken = smoothstep(0.25, 0.45, hash(vec2(floor(n.y * 14.0 + hash(vec2(life, lane)) * 30.0), life + lane)));
      float shimmer = 0.85 + 0.15 * hash(vec2(frame, 51.0 + lane));
      vec3 ink = lane == 2.0 ? vec3(0.06, 0.05, 0.04) : vec3(0.96, 0.95, 0.9);
      colour.rgb = mix(colour.rgb, ink, core * broken * shimmer * uScratch);
    }
    // Dust and hairs: a few dark and bright specks a few pixels across, a new handful every frame.
    vec2 speckCell = floor(px / 36.0);
    float pick = hash(speckCell + frame * vec2(3.1, 5.7));
    if (pick > 0.9965) {
      vec2 centre = (speckCell + vec2(hash(speckCell + frame), hash(speckCell - frame))) * 36.0;
      vec2 d = px - centre;
      float r = 2.0 + 3.0 * hash(speckCell * 1.7 + frame);
      float hair = step(0.5, hash(speckCell * 2.3 + frame));
      float shape = hair > 0.5 ? (1.0 - smoothstep(0.8, 1.6, abs(d.x * 0.6 + d.y * 0.8 - sin(d.y * 0.25) * 3.0))) * step(length(d), r * 4.0) : 1.0 - smoothstep(r * 0.6, r, length(d));
      colour.rgb = mix(colour.rgb, pick > 0.9988 ? vec3(0.95) : vec3(0.04), shape * uScratch);
    }
  }
  vec2 v = (n - 0.5) * vec2(1.0, 0.75);
  colour.rgb *= 1.0 - smoothstep(0.25, 0.75, length(v)) * 0.55;
  finalColor = vec4(colour.rgb, 1.0);
}
`;

/** A rectangle in shares of the frame. */
type Box = { x: number; y: number; w: number; h: number };

/** The biggest part of the frame with the shape of `w`×`h`, centred on (cx, cy) and `zoom` times closer, kept inside the frame. */
function coverCrop(w: number, h: number, cx = 0.5, cy = 0.5, zoom = 1): Rectangle {
  const aspect = w / h;
  let cw = WIDTH;
  let ch = WIDTH / aspect;
  if (ch > HEIGHT) { ch = HEIGHT; cw = HEIGHT * aspect; }
  cw /= zoom;
  ch /= zoom;
  const x = Math.min(WIDTH - cw, Math.max(0, cx * WIDTH - cw / 2));
  const y = Math.min(HEIGHT - ch, Math.max(0, cy * HEIGHT - ch / 2));
  return new Rectangle(Math.round(x), Math.round(y), Math.max(1, Math.round(cw)), Math.max(1, Math.round(ch)));
}

/** Where a slice of the frame (`from`, in shares) is shown, cut to the shape of the panel so nothing is stretched. */
function sliceCrop(from: Box, w: number, h: number): Rectangle {
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  const aspect = w / h;
  let cw = from.w * WIDTH;
  let ch = cw / aspect;
  if (ch > from.h * HEIGHT) { ch = from.h * HEIGHT; cw = ch * aspect; }
  const x = Math.min(WIDTH - cw, Math.max(0, cx * WIDTH - cw / 2));
  const y = Math.min(HEIGHT - ch, Math.max(0, cy * HEIGHT - ch / 2));
  return new Rectangle(Math.round(x), Math.round(y), Math.max(1, Math.round(cw)), Math.max(1, Math.round(ch)));
}

/** A part of the frame (in its 1080×1920 measures) as a part of `picture`, which may be drawn smaller (a preset's pass on the preview). */
function inSource(picture: Texture, frame: Rectangle): Rectangle {
  const sx = picture.source.width / WIDTH;
  const sy = picture.source.height / HEIGHT;
  return new Rectangle(frame.x * sx, frame.y * sy, Math.max(1, frame.width * sx), Math.max(1, frame.height * sy));
}

type Look = {
  /** The colour behind the panels; 'blur' is the reel itself, soft and dark. */
  backdrop: string | 'blur';
};

const BLACK = '#0b0b0c';
const LIGHT = '#f7f4ee';
/** Whether a colour reads on black. */
const light = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.5;
};
/** Triptych: the frame split into three upright panels, pulled apart with a clear black gap and the same margin around them. */
const TRIPTYCH_GAP: Record<string, number> = { narrow: 32, medium: 48, wide: 72, breathing: 60 };

/**
 * Collage: three parts of the frame (`cx`, `cy`, `zoom`) cut out, with no border, and laid out (`at`, centre and size in shares of
 * the frame, `tilt` in degrees), always over the reel itself, blurred and playing: never a flat colour.
 */
type CollagePiece = { cx: number; cy: number; zoom: number; at: Box; tilt: number };
const COLLAGE: Record<string, { shadow: number; pieces: CollagePiece[] }> = {
  editorial: {
    shadow: 0.4,
    pieces: [
      { cx: 0.5, cy: 0.35, zoom: 1.1, at: { x: 0.42, y: 0.27, w: 0.72, h: 0.4 }, tilt: -3 },
      { cx: 0.62, cy: 0.62, zoom: 1.8, at: { x: 0.66, y: 0.6, w: 0.5, h: 0.3 }, tilt: 4 },
      { cx: 0.4, cy: 0.45, zoom: 2.6, at: { x: 0.32, y: 0.8, w: 0.44, h: 0.22 }, tilt: -6 },
    ],
  },
  scatter: {
    shadow: 0.45,
    pieces: [
      { cx: 0.5, cy: 0.3, zoom: 1.4, at: { x: 0.34, y: 0.2, w: 0.56, h: 0.3 }, tilt: -7 },
      { cx: 0.5, cy: 0.5, zoom: 1.0, at: { x: 0.64, y: 0.5, w: 0.58, h: 0.32 }, tilt: 5 },
      { cx: 0.4, cy: 0.75, zoom: 2.2, at: { x: 0.36, y: 0.8, w: 0.54, h: 0.28 }, tilt: -4 },
    ],
  },
  stack: {
    shadow: 0.5,
    pieces: [
      { cx: 0.5, cy: 0.25, zoom: 1.2, at: { x: 0.5, y: 0.22, w: 0.86, h: 0.3 }, tilt: -2.5 },
      { cx: 0.5, cy: 0.5, zoom: 1.0, at: { x: 0.5, y: 0.5, w: 0.9, h: 0.32 }, tilt: 2 },
      { cx: 0.5, cy: 0.75, zoom: 1.6, at: { x: 0.5, y: 0.78, w: 0.84, h: 0.3 }, tilt: -1.5 },
    ],
  },
  offset: {
    shadow: 0.55,
    pieces: [
      { cx: 0.45, cy: 0.4, zoom: 1.0, at: { x: 0.4, y: 0.33, w: 0.7, h: 0.5 }, tilt: 0 },
      { cx: 0.6, cy: 0.6, zoom: 1.7, at: { x: 0.64, y: 0.66, w: 0.6, h: 0.4 }, tilt: 0 },
      { cx: 0.5, cy: 0.3, zoom: 3.0, at: { x: 0.24, y: 0.84, w: 0.32, h: 0.2 }, tilt: 0 },
    ],
  },
};

/** Bento: rounded tiles with gaps (`at`, in shares of the inner area), each a different part of the frame (`cx`, `cy`) at its own zoom. */
type BentoTile = { at: Box; cx: number; cy: number; zoom: number };
const BENTO: Record<string, BentoTile[]> = {
  'hero-left': [
    { at: { x: 0, y: 0, w: 0.6, h: 1 }, cx: 0.5, cy: 0.5, zoom: 1 },
    { at: { x: 0.6, y: 0, w: 0.4, h: 0.5 }, cx: 0.55, cy: 0.3, zoom: 2.2 },
    { at: { x: 0.6, y: 0.5, w: 0.4, h: 0.5 }, cx: 0.45, cy: 0.7, zoom: 2.2 },
  ],
  'hero-top': [
    { at: { x: 0, y: 0, w: 1, h: 0.56 }, cx: 0.5, cy: 0.42, zoom: 1 },
    { at: { x: 0, y: 0.56, w: 0.5, h: 0.44 }, cx: 0.35, cy: 0.55, zoom: 2.4 },
    { at: { x: 0.5, y: 0.56, w: 0.5, h: 0.44 }, cx: 0.65, cy: 0.7, zoom: 2.4 },
  ],
  mosaic: [
    { at: { x: 0, y: 0, w: 1, h: 0.38 }, cx: 0.5, cy: 0.35, zoom: 1.1 },
    { at: { x: 0, y: 0.38, w: 0.5, h: 0.3 }, cx: 0.3, cy: 0.5, zoom: 2.6 },
    { at: { x: 0.5, y: 0.38, w: 0.5, h: 0.62 }, cx: 0.6, cy: 0.6, zoom: 1.5 },
    { at: { x: 0, y: 0.68, w: 0.5, h: 0.32 }, cx: 0.45, cy: 0.8, zoom: 2.8 },
  ],
  strip: [
    { at: { x: 0, y: 0, w: 1, h: 0.34 }, cx: 0.5, cy: 0.3, zoom: 1.2 },
    { at: { x: 0, y: 0.34, w: 1, h: 0.33 }, cx: 0.5, cy: 0.5, zoom: 1.9 },
    { at: { x: 0, y: 0.67, w: 1, h: 0.33 }, cx: 0.5, cy: 0.7, zoom: 1.4 },
  ],
};
/** How many tiles a Bento variant has: the reel plays an edit of its own in each (`splitReel`). */
export const bentoTiles = (variant: string | undefined) => (BENTO[variant ?? ''] ?? BENTO['hero-left']).length;
const BENTO_MARGIN = 32;
const BENTO_GAP = 22;
const BENTO_RADIUS = 30;

/**
 * Colored Frame: the whole picture, smaller and the same shape as the card, centred on black or white, its corners rounded and edged
 * in a thin line of the other colour. `scale` is its size against the card.
 */
const FRAME_LOOK: Record<string, { matte: string; edge: string; scale: number }> = {
  slim: { matte: '#000000', edge: '#ffffff', scale: 0.55 },
  bold: { matte: '#ffffff', edge: '#000000', scale: 0.55 },
  accent: { matte: '#000000', edge: '#ffffff', scale: 0.62 },
  ink: { matte: '#ffffff', edge: '#000000', scale: 0.62 },
};
/** Colored Frame's lyrics stay on the solid colour, in the bands above and below the video: this far from the frame's sides and from the band's edges. */
const BAND_SIDE = 60;
const BAND_PAD = 40;
const FRAME_RADIUS = 36;
const FRAME_EDGE = 4;

/** Fisheye: one round lens in the black, centred across and a little above the middle; the variants bulge more. */
const LENS_RADIUS = 0.86;
const LENS_CY = 0.42;
const LENS: Record<string, { bend: number; reach: number }> = {
  subtle: { bend: 0.85, reach: 0.6 },
  medium: { bend: 1.05, reach: 0.64 },
  strong: { bend: 1.22, reach: 0.72 },
  extreme: { bend: 1.38, reach: 0.8 },
};
/** Under Fisheye the lyrics are made smaller and moved into the black below the lens (`LYRICS_AT`, a share of the height). */
const LYRICS_SCALE = 0.7;
const LYRICS_AT = 0.82;
const GRAIN_LOOK: Record<string, { amount: number; size: number; flicker: number; scratch: number; halation: number; sepia: number; fade: number }> = {
  fine: { amount: 0.14, size: 2.5, flicker: 0.03, scratch: 0.45, halation: 0, sepia: 0.25, fade: 0.1 },
  classic: { amount: 0.18, size: 3, flicker: 0.05, scratch: 0.7, halation: 0.2, sepia: 0.35, fade: 0.08 },
  heavy: { amount: 0.24, size: 3.5, flicker: 0.07, scratch: 1, halation: 0, sepia: 0.5, fade: 0.1 },
  halation: { amount: 0.15, size: 3, flicker: 0.04, scratch: 0.5, halation: 0.6, sepia: 0.3, fade: 0.08 },
};

/** Double Exposure: the same moment exposed twice, the second turned, moved or brought closer; still, so nothing flickers. */
const DOUBLE_LOOK: Record<string, { zoom: number; flip: boolean; shift: number; y: number; alpha: number; screen: boolean; dim: number }> = {
  blend: { zoom: 1.35, flip: true, shift: 0, y: 0.46, alpha: 0.45, screen: false, dim: 0xffffff },
  screen: { zoom: 1.6, flip: true, shift: 0, y: 0.44, alpha: 0.75, screen: true, dim: 0x808080 },
  'offset-cut': { zoom: 1.3, flip: false, shift: 0.1, y: 0.5, alpha: 0.8, screen: true, dim: 0x9a9a9a },
  'offset-far': { zoom: 2.1, flip: false, shift: 0, y: 0.62, alpha: 0.75, screen: true, dim: 0x8c8c8c },
};

/**
 * Sideways: the card is a landscape video turned a quarter clockwise, so the viewer turns their head or phone. The landscape frame is the
 * whole upright picture between blurred sides of itself.
 */
const SIDEWAYS_TURN = 1;
/** Sideways' lyrics, turned with the picture, keep this far from the landscape frame's ends and its top and bottom. */
const TURNED_SIDE = 120;
const TURNED_PAD = 90;

/** How many of the last frames the live preview keeps for Stutter to rock back over (over 130 ms at 60 fps). */
const STUTTER_RECENT = 10;

/** `resolution`: the renderer's (below 1 for the preview, which draws fewer pixels). */
export function createTreatmentWorld(resolution = 1): TreatmentWorld {
  const root = new Container();
  const backdrop = new Graphics();
  const blurred = new Sprite();
  blurred.width = WIDTH;
  blurred.height = HEIGHT;
  blurred.alpha = 0.75;
  const panels = new Container();
  const treated = new Sprite();
  const scrim = new Graphics();
  const type = createTypeLayer();
  /** Colored Frame's second line of lyrics, in the band below the video (`type` takes the band above). */
  const below = createTypeLayer();
  root.addChild(backdrop, blurred, panels, treated, scrim, type.root, below.root);

  let sourceRt: RenderTexture | null = null;
  let smallRt: RenderTexture | null = null;
  const softly = new BlurFilter({ strength: 4, quality: 2 });
  let built: { key: string; look: Look; textures: Texture[] } | null = null;

  const fisheye = makeFilter(FISHEYE, 'treatment-fisheye', { uBend: 1, uRadius: LENS_RADIUS, uReach: 0.7, uAspect: HEIGHT / WIDTH, uCentreY: LENS_CY });
  const grain = makeFilter(GRAIN, 'treatment-grain', { uTime: 0, uAmount: 0.2, uSize: 2, uFlicker: 0, uScratch: 0, uHalation: 0, uSepia: 0, uFade: 0, uEnergy: 0, uAspect: HEIGHT / WIDTH });
  // Broken Screen's frozen blocks hold the frame of the last hit: it is copied here when the hit lands, while the card plays through.
  const frozenRt = RenderTexture.create({ width: WIDTH, height: HEIGHT, resolution });
  let frozenFor = '';
  let frozenStage = -1;
  let frozen = false;
  const broken = makeFilter(BROKEN, 'treatment-broken', { uStage: 0, uAge: 1e6, uSeed: 0, uMode: 0, uAspect: HEIGHT / WIDTH, uTime: 0, uHasFrozen: 0, ...brokenBlocks(0, 0) }, { uFrozen: frozenRt.source });
  // Stutter, live: the last frames drawn (at half size: it is the preview), so a judder can rock back over them. The cloud
  // render seeks each rocked frame itself.
  const recent = Array.from({ length: STUTTER_RECENT }, () => ({ rt: RenderTexture.create({ width: WIDTH / 2, height: HEIGHT / 2, resolution: 1 }), ms: -Infinity }));
  let recentAt = 0;
  const stuttered = new Sprite();
  stuttered.anchor.set(0.5);
  const flash = new Graphics();
  const doubleBase = new Sprite();
  const doubleOver = new Sprite();
  doubleOver.anchor.set(0.5);
  const doubleLayer = new Container();
  doubleLayer.addChild(doubleBase, doubleOver);
  root.addChildAt(doubleLayer, 3);
  root.addChildAt(stuttered, root.getChildIndex(treated) + 1);
  root.addChildAt(flash, root.getChildIndex(stuttered) + 1);
  const page = createTypewriterPage();
  root.addChildAt(page.root, root.getChildIndex(type.root));
  const chat = createScreenshotChat();
  root.addChildAt(chat.root, root.getChildIndex(type.root));

  function rt(current: RenderTexture | null, w = WIDTH, h = HEIGHT) {
    return current ?? RenderTexture.create({ width: w, height: h, resolution });
  }

  function paint(texture: Texture, renderer: Renderer, into: RenderTexture, filters: Filter[] = []) {
    const sprite = new Sprite(texture);
    sprite.width = into.width;
    sprite.height = into.height;
    sprite.filters = filters;
    renderer.render({ container: sprite, target: into, clear: true });
    sprite.destroy();
  }

  function clearBuilt() {
    if (!built) return;
    for (const child of panels.removeChildren()) child.destroy({ children: true });
    for (const texture of built.textures) texture.destroy(false);
    built = null;
  }

  /** One part of the picture as a sprite of `w`×`h`; its texture is kept to be freed when the look changes. */
  function piece(source: Texture, frame: Rectangle, w: number, h: number, textures: Texture[]) {
    const texture = new Texture({ source: source.source, frame });
    textures.push(texture);
    const sprite = new Sprite(texture);
    sprite.width = w;
    sprite.height = h;
    return sprite;
  }

  function buildTriptych(variant: string, source: RenderTexture, textures: Texture[]): Look {
    const gap = TRIPTYCH_GAP[variant] ?? 48;
    const w = (WIDTH - 4 * gap) / 3;
    const h = HEIGHT - 2 * gap;
    for (const index of [0, 1, 2]) {
      const sprite = piece(source, sliceCrop({ x: index / 3, y: 0, w: 1 / 3, h: 1 }, w, h), w, h, textures);
      sprite.position.set(gap + index * (w + gap), gap);
      panels.addChild(sprite);
    }
    return { backdrop: BLACK };
  }

  function buildCollage(variant: string, source: RenderTexture, textures: Texture[]): Look {
    const spec = COLLAGE[variant] ?? COLLAGE.editorial;
    for (const card of spec.pieces) {
      const w = card.at.w * WIDTH;
      const h = card.at.h * HEIGHT;
      const holder = new Container();
      const shadow = new Graphics();
      shadow.rect(-w / 2 + 14, -h / 2 + 22, w, h);
      shadow.fill({ color: 0x000000, alpha: spec.shadow });
      const sprite = piece(source, coverCrop(w, h, card.cx, card.cy, card.zoom), w, h, textures);
      sprite.position.set(-w / 2, -h / 2);
      holder.addChild(shadow, sprite);
      holder.position.set(card.at.x * WIDTH, card.at.y * HEIGHT);
      holder.rotation = (card.tilt * Math.PI) / 180;
      panels.addChild(holder);
    }
    return { backdrop: 'blur' };
  }

  /** `own`: the pictures of the other tiles, each its own edit, shown whole; without them each tile is a part of the first's picture. */
  function buildBento(variant: string, source: RenderTexture, own: readonly Texture[], textures: Texture[]): Look {
    const tiles = BENTO[variant] ?? BENTO['hero-left'];
    const innerW = WIDTH - 2 * BENTO_MARGIN;
    const innerH = HEIGHT - 2 * BENTO_MARGIN;
    const half = BENTO_GAP / 2;
    tiles.forEach((tile, index) => {
      const left = tile.at.x > 0 ? half : 0;
      const right = tile.at.x + tile.at.w < 0.999 ? half : 0;
      const top = tile.at.y > 0 ? half : 0;
      const bottom = tile.at.y + tile.at.h < 0.999 ? half : 0;
      const x = BENTO_MARGIN + tile.at.x * innerW + left;
      const y = BENTO_MARGIN + tile.at.y * innerH + top;
      const w = tile.at.w * innerW - left - right;
      const h = tile.at.h * innerH - top - bottom;
      const picture = index > 0 ? own[index - 1] : undefined;
      const sprite = picture ? piece(picture, inSource(picture, coverCrop(w, h)), w, h, textures) : piece(source, coverCrop(w, h, tile.cx, tile.cy, tile.zoom), w, h, textures);
      sprite.position.set(x, y);
      const mask = new Graphics();
      mask.roundRect(x, y, w, h, BENTO_RADIUS);
      mask.fill({ color: 0xffffff });
      sprite.mask = mask;
      panels.addChild(mask, sprite);
    });
    return { backdrop: BLACK };
  }

  function buildFrame(variant: string, source: RenderTexture, textures: Texture[]): Look {
    const look = FRAME_LOOK[variant] ?? FRAME_LOOK.slim;
    const w = Math.round(WIDTH * look.scale);
    const h = Math.round(HEIGHT * look.scale);
    const x = Math.round((WIDTH - w) / 2);
    const y = Math.round((HEIGHT - h) / 2);
    const edge = new Graphics();
    edge.roundRect(x - FRAME_EDGE, y - FRAME_EDGE, w + 2 * FRAME_EDGE, h + 2 * FRAME_EDGE, FRAME_RADIUS + FRAME_EDGE);
    edge.fill({ color: look.edge });
    const sprite = piece(source, coverCrop(w, h), w, h, textures);
    sprite.position.set(x, y);
    const mask = new Graphics();
    mask.roundRect(x, y, w, h, FRAME_RADIUS);
    mask.fill({ color: 0xffffff });
    sprite.mask = mask;
    panels.addChild(edge, mask, sprite);
    return { backdrop: look.matte };
  }

  /** Built in the landscape frame (HEIGHT wide, WIDTH tall); `update` turns the panels onto the card. */
  function buildSideways(source: RenderTexture, textures: Texture[]): Look {
    const w = HEIGHT;
    const h = WIDTH;
    if (smallRt) {
      const band = (smallRt.width * h) / w;
      const blur = new Texture({ source: smallRt.source, frame: new Rectangle(0, Math.round((smallRt.height - band) / 2), smallRt.width, Math.max(1, Math.round(band))) });
      textures.push(blur);
      const sides = new Sprite(blur);
      sides.width = w;
      sides.height = h;
      sides.alpha = 0.75;
      panels.addChild(sides);
    }
    const upright = Math.round((h * WIDTH) / HEIGHT);
    const sprite = piece(source, new Rectangle(0, 0, WIDTH, HEIGHT), upright, h, textures);
    sprite.position.set((w - upright) / 2, 0);
    panels.addChild(sprite);
    return { backdrop: BLACK };
  }

  function build(kind: TreatmentId, variant: string, source: RenderTexture, tiles: readonly Texture[]) {
    const own = kind === 'bento' ? tiles : [];
    const key = `${kind}:${variant}:${own.map(tile => tile.source.uid).join(',')}`;
    if (built?.key === key) return built.look;
    clearBuilt();
    const textures: Texture[] = [];
    const look = kind === 'triptych' ? buildTriptych(variant, source, textures)
      : kind === 'collage' ? buildCollage(variant, source, textures)
        : kind === 'bento' ? buildBento(variant, source, own, textures)
          : kind === 'frame' ? buildFrame(variant, source, textures)
            : kind === 'sideways' ? buildSideways(source, textures)
              : { backdrop: BLACK };
    built = { key, look, textures };
    return look;
  }

  function hideAll() {
    treated.visible = false;
    treated.filters = [];
    stuttered.visible = false;
    flash.clear();
    doubleLayer.visible = false;
    panels.visible = false;
    blurred.visible = false;
    page.root.visible = false;
    chat.root.visible = false;
    backdrop.clear();
  }

  return {
    root,
    update(input, renderer) {
      const kind = input.treatment;
      const variant = input.treatmentVariant;
      const texture = input.background;
      hideAll();
      if (!kind || !variant || !texture) {
        clearBuilt();
        scrim.clear();
        const none: TypeFrame = {
          ms: 0, words: [], beat: 0, beatIndex: 0, energy: 0, seed: 0,
          ink: '#fff', accent: '#fff', shadow: '#000', font: 'Anton', fontSecondary: 'Anton',
        };
        type.paint('minimal', none);
        below.paint('minimal', none);
        return;
      }

      const palette = analyzeTexture(texture);
      sourceRt = rt(sourceRt);
      paint(texture, renderer, sourceRt);
      const energy = input.energy;
      const sliced = kind === 'triptych' || kind === 'collage' || kind === 'bento' || kind === 'frame' || kind === 'sideways';
      const turn = kind === 'sideways' ? SIDEWAYS_TURN : 0;
      panels.pivot.set(turn ? HEIGHT / 2 : 0, turn ? WIDTH / 2 : 0);
      panels.position.set(turn ? WIDTH / 2 : 0, turn ? HEIGHT / 2 : 0);
      panels.rotation = (turn * Math.PI) / 2;

      if (sliced) {
        smallRt = rt(smallRt, Math.round(WIDTH / 6), Math.round(HEIGHT / 6));
        const look = build(kind, variant, sourceRt, input.tiles ?? []);
        panels.visible = true;
        backdrop.rect(0, 0, WIDTH, HEIGHT);
        backdrop.fill({ color: look.backdrop === 'blur' ? BLACK : look.backdrop });
        if (look.backdrop === 'blur' || kind === 'sideways') paint(sourceRt, renderer, smallRt, [softly]);
        if (look.backdrop === 'blur') {
          blurred.texture = smallRt;
          blurred.width = WIDTH;
          blurred.height = HEIGHT;
          blurred.visible = true;
        }
      } else {
        clearBuilt();
        backdrop.rect(0, 0, WIDTH, HEIGHT);
        backdrop.fill({ color: BLACK });
      }

      // The lens covers the lyrics; everywhere else they are over the picture.
      root.setChildIndex(treated, kind === 'fisheye' ? root.children.length - 1 : root.getChildIndex(panels) + 1);
      type.root.pivot.set(kind === 'fisheye' ? WIDTH / 2 : 0, kind === 'fisheye' ? HEIGHT * 0.58 : 0);
      type.root.position.set(kind === 'fisheye' ? WIDTH / 2 : 0, kind === 'fisheye' ? HEIGHT * LYRICS_AT : 0);
      type.root.scale.set(kind === 'fisheye' ? LYRICS_SCALE : 1);
      type.root.rotation = 0;

      if (kind === 'fisheye') {
        const lens = LENS[variant] ?? LENS.medium;
        treated.visible = true;
        treated.texture = sourceRt;
        treated.width = WIDTH;
        treated.height = HEIGHT;
        fisheye.set({ uBend: lens.bend, uReach: lens.reach });
        treated.filters = [fisheye.filter];
      } else if (kind === 'grain') {
        const look = GRAIN_LOOK[variant] ?? GRAIN_LOOK.classic;
        treated.visible = true;
        treated.texture = sourceRt;
        treated.width = WIDTH;
        treated.height = HEIGHT;
        grain.set({
          uTime: input.ms / 1000, uAmount: look.amount, uSize: look.size, uFlicker: look.flicker,
          uScratch: look.scratch, uHalation: look.halation, uSepia: look.sepia, uFade: look.fade, uEnergy: energy,
        });
        treated.filters = [grain.filter];
      } else if (kind === 'broken') {
        const look = BROKEN_LOOK[variant] ?? BROKEN_LOOK.shatter;
        const { stage, ageMs } = brokenStage(input.ms, brokenHitsMs(input.beatsMs));
        treated.visible = true;
        treated.texture = sourceRt;
        treated.width = WIDTH;
        treated.height = HEIGHT;
        const seed = input.layout.seed % 97;
        // A frame is frozen only when the hit was played through (the frame before it was drawn here): a still or a jump shows shifted blocks instead.
        const card = `${seed}|${variant}`;
        if (card !== frozenFor || stage !== frozenStage) {
          frozen = card === frozenFor && stage === frozenStage + 1 && (frozen || frozenStage === 0);
          if (frozen) paint(sourceRt, renderer, frozenRt);
          frozenFor = card;
          frozenStage = stage;
        }
        broken.set({ uStage: stage, uAge: ageMs, uSeed: seed, uMode: look.mode, uTime: input.ms / 1000, uHasFrozen: frozen ? 1 : 0, ...brokenBlocks(look.mode, seed) });
        treated.filters = [broken.filter];
      } else if (kind === 'typewriter') {
        treated.visible = true;
        treated.texture = sourceRt;
        treated.width = WIDTH;
        treated.height = HEIGHT;
        treated.filters = [page.paper];
        page.root.visible = true;
        page.update({ cues: input.cues, ms: input.ms, seed: input.layout.seed, variant, lyrics: input.lyrics });
      } else if (kind === 'screenshot') {
        // The phone stands over the reel, blurred and dark; its chat is the lyrics.
        smallRt = rt(smallRt, Math.round(WIDTH / 6), Math.round(HEIGHT / 6));
        paint(sourceRt, renderer, smallRt, [softly]);
        blurred.texture = smallRt;
        blurred.width = WIDTH;
        blurred.height = HEIGHT;
        blurred.visible = true;
        chat.root.visible = true;
        chat.update({ cues: input.cues, ms: input.ms, seed: input.layout.seed, variant, clock: input.clock });
      } else if (kind === 'stutter') {
        const hold = stutterAt(input.ms, input.beatsMs, input.downbeatsMs, variant);
        let shown: Texture = sourceRt;
        if (input.live && !hold) {
          paint(sourceRt, renderer, recent[recentAt].rt);
          recent[recentAt].ms = input.ms;
          recentAt = (recentAt + 1) % recent.length;
        } else if (input.live && hold) {
          const wanted = stutterSourceMs(input.ms, input.beatsMs, input.downbeatsMs, variant);
          const nearest = recent.reduce((best, frame) => (Math.abs(frame.ms - wanted) < Math.abs(best.ms - wanted) ? frame : best));
          if (Number.isFinite(nearest.ms)) shown = nearest.rt;
        }
        const push = hold ? stutterKick(hold, variant) : { scale: 1, x: 0, y: 0, flash: 0 };
        stuttered.visible = true;
        stuttered.texture = shown;
        stuttered.width = WIDTH * push.scale;
        stuttered.height = HEIGHT * push.scale;
        stuttered.position.set(WIDTH / 2 + push.x, HEIGHT / 2 + push.y);
        if (push.flash > 0.01) {
          flash.rect(0, 0, WIDTH, HEIGHT);
          flash.fill({ color: '#ffffff', alpha: push.flash });
        }
      } else if (kind === 'double') {
        const look = DOUBLE_LOOK[variant] ?? DOUBLE_LOOK.blend;
        doubleLayer.visible = true;
        doubleBase.texture = sourceRt;
        doubleBase.width = WIDTH;
        doubleBase.height = HEIGHT;
        doubleBase.tint = look.dim;
        doubleOver.texture = sourceRt;
        doubleOver.width = WIDTH * look.zoom;
        doubleOver.height = HEIGHT * look.zoom;
        if (look.flip) doubleOver.scale.x *= -1;
        doubleOver.position.set(WIDTH * (0.5 + look.shift), HEIGHT * look.y);
        doubleOver.alpha = look.alpha;
        doubleOver.blendMode = look.screen ? 'screen' : 'normal';
      }

      scrim.clear();
      if (input.lyrics && palette.scrim.alpha > 0 && (kind === 'grain' || kind === 'double' || kind === 'broken' || kind === 'stutter')) {
        scrim.rect(0, 0, WIDTH, HEIGHT);
        scrim.fill({ color: palette.scrim.color, alpha: palette.scrim.alpha * 0.6 });
      }

      const style = input.typeStyle ?? 'minimal';
      // Typewriter's lyrics are typed on its page and Screenshot's are its messages, not set in the card's type.
      const words: TimedWord[] = !input.lyrics || !input.phrase || kind === 'typewriter' || kind === 'screenshot' ? [] : input.words.length
        ? [...input.words]
        : [{ text: input.phrase, startMs: 0, endMs: 600 }];
      const frame = { ms: input.ms, beat: input.beat, beatIndex: input.beatIndex, energy: input.energy, seed: input.layout.seed, font: input.font, fontSecondary: input.fontSecondary, finish: input.typeFinish, emphasis: input.typeEmphasis };

      if (kind === 'frame') {
        // The phrase is shared out over the two bands of solid colour: its first half above the video, the rest below; never over the video.
        const look = FRAME_LOOK[variant] ?? FRAME_LOOK.slim;
        const dark = look.matte === '#000000';
        const colours = { ink: dark ? LIGHT : BLACK, accent: dark ? LIGHT : BLACK, shadow: dark ? '#000000' : '#ffffff', screen: true };
        const half = Math.ceil(words.length / 2);
        const band = (HEIGHT * (1 - look.scale)) / 2 - FRAME_EDGE;
        for (const [layer, part, middle] of [[type, words.slice(0, half), band / 2], [below, words.slice(half), HEIGHT - band / 2]] as const) {
          layer.root.pivot.set(0, 0);
          layer.root.position.set(0, 0);
          layer.root.scale.set(1);
          layer.paint(style, { ...frame, ...colours, words: part });
          const bounds = layer.root.getLocalBounds();
          if (!part.length || bounds.width <= 0 || bounds.height <= 0) continue;
          const fit = Math.min(1, (WIDTH - BAND_SIDE * 2) / bounds.width, (band - BAND_PAD * 2) / bounds.height);
          layer.root.pivot.set(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
          layer.root.position.set(WIDTH / 2, middle);
          layer.root.scale.set(fit);
        }
        return;
      }

      below.root.pivot.set(0, 0);
      below.root.position.set(0, 0);
      below.root.scale.set(1);
      below.paint(style, { ...frame, words: [], ink: LIGHT, accent: LIGHT, shadow: '#000000' });
      const onBlack = kind === 'fisheye';
      const colours = typeColours(palette, input.typeAccent);
      type.paint(style, {
        ...frame,
        words,
        ...colours,
        ...(onBlack ? { ink: LIGHT, accent: light(colours.accent) ? colours.accent : LIGHT, shadow: '#000000', onAccent: '#0d0d12' } : {}),
      });
      if (turn) {
        // Sideways: the lyrics turn with the picture, centred and fitted in the landscape frame.
        const bounds = type.root.getLocalBounds();
        if (bounds.width > 0 && bounds.height > 0) {
          type.root.pivot.set(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
          type.root.position.set(WIDTH / 2, HEIGHT / 2);
          type.root.scale.set(Math.min(1, (HEIGHT - 2 * TURNED_SIDE) / bounds.width, (WIDTH - 2 * TURNED_PAD) / bounds.height));
          type.root.rotation = (turn * Math.PI) / 2;
        }
      }
    },
    destroy() {
      clearBuilt();
      sourceRt?.destroy(true);
      smallRt?.destroy(true);
      softly.destroy();
      fisheye.filter.destroy();
      grain.filter.destroy();
      broken.filter.destroy();
      frozenRt.destroy(true);
      for (const frame of recent) frame.rt.destroy(true);
      page.destroy();
      chat.destroy();
      type.destroy();
      below.destroy();
      root.destroy({ children: true });
    },
  };
}
