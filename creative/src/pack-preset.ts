/**
 * The edit preset's pass (`edit-presets.ts`): the Directed picture drawn once more through the preset's camera, colour and texture
 * (`preset-motion.ts` says what, at each moment), with the camcorder's REC display on top for the take that has it. What comes out is
 * the picture Directed and every treatment are then made of, so the lyrics stay on top, untouched. Preview and cloud render share this code.
 */
import { Container, Filter, GlProgram, Graphics, RenderTexture, Sprite, Text, UniformGroup, type Renderer, type Texture } from 'pixi.js';
import { HEIGHT, WIDTH } from './composition';
import { references } from './pack-palette';
import type { PresetFrame } from './preset-motion';

const VERTEX = `
in vec2 aPosition;
out vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
void main(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}
`;

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform float uTime;
uniform float uSeed;
uniform float uAspect;
uniform float uZoom;
uniform float uShiftX;
uniform float uShiftY;
uniform float uRotate;
uniform float uWhip;
uniform float uZoomBlur;
uniform float uBarrel;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uLift;
uniform float uCrush;
uniform float uShR;
uniform float uShG;
uniform float uShB;
uniform float uHiR;
uniform float uHiG;
uniform float uHiB;
uniform float uMono;
uniform float uTsR;
uniform float uTsG;
uniform float uTsB;
uniform float uThR;
uniform float uThG;
uniform float uThB;
uniform float uHalation;
uniform float uHaR;
uniform float uHaG;
uniform float uHaB;
uniform float uGrain;
uniform float uGrainSize;
// The pass's pixels per pixel of the frame (below 1 in the preview): grain and scanlines are sized in the frame's pixels.
uniform float uScale;
uniform float uChroma;
uniform float uTracking;
uniform float uScan;
uniform float uSoften;
uniform float uSharpen;
uniform float uVignette;
uniform float uFlash;
uniform float uLeak;
uniform float uLeakX;
uniform float uTear;
uniform float uPulse;
uniform float uGate;
uniform float uEdgeBlur;
uniform float uFlR;
uniform float uFlG;
uniform float uFlB;
uniform float uTrails;
uniform float uSparkle;
uniform float uPixel;
uniform float uRain;
uniform float uBokeh;
uniform float uPrism;
uniform float uGlitch;
uniform float uGlitchK;
uniform float uGlitchAt;
uniform float uGlitchTick;
uniform float uGlitchDense;
uniform float uStreak;
uniform float uStar;
uniform float uMist;
uniform float uDust;
uniform float uWarble;
uniform float uLkR;
uniform float uLkG;
uniform float uLkB;

vec2 frameMax() { return uOutputFrame.zw * uInputSize.zw; }
vec2 mirrored(vec2 n) { return 1.0 - abs(1.0 - mod(n, 2.0)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 pick(vec2 n) { return texture(uTexture, mirrored(n) * frameMax()).rgb; }
bool glitchIs(float kind) { return abs(uGlitch - kind) < 0.5; }
/** The glitch's own number k at this tick, in 0..1. */
float gh(float k) { return hash(vec2(uGlitchTick * 0.731 + k * 13.17, k * 7.31 + uGlitchTick * 0.137)); }
/** Whether the glitch's piece k is on at this tick: more often the denser the glitch is now. */
bool piece(float k, float often) { return uGlitchK > 0.0 && gh(k) < uGlitchDense * often; }
/** A thermal camera's colours, from cold to hot. */
vec3 thermal(float l) {
  vec3 c = mix(vec3(0.03, 0.02, 0.25), vec3(0.45, 0.05, 0.65), smoothstep(0.0, 0.35, l));
  c = mix(c, vec3(0.1, 0.8, 0.9), smoothstep(0.35, 0.6, l));
  c = mix(c, vec3(1.0, 0.9, 0.2), smoothstep(0.6, 0.85, l));
  return mix(c, vec3(1.0), smoothstep(0.85, 1.0, l));
}

/** Where the camera looks for a point of the frame: the wide lens bends the edges, then the camera turns, closes in and moves. */
vec2 camera(vec2 n) {
  vec2 d = n - 0.5;
  if (uBarrel > 0.0) {
    vec2 a = d * vec2(1.0, uAspect);
    float r2 = dot(a, a) / (0.25 + 0.25 * uAspect * uAspect);
    d *= (1.0 + uBarrel * r2) / (1.0 + uBarrel);
  }
  vec2 p = d * vec2(1.0, uAspect);
  float c = cos(uRotate);
  float s = sin(uRotate);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) / uZoom;
  return p / vec2(1.0, uAspect) + 0.5 - vec2(uShiftX, uShiftY);
}

/** A sparkle's light at d (shares of the width) from its middle, r long: a cross of thin rays, short diagonals and a bright core. */
float twinkle(vec2 d, float r) {
  vec2 a = abs(d);
  float axes = max(0.0, 1.0 - a.x / r) * exp(-a.y * 650.0) + max(0.0, 1.0 - a.y / r) * exp(-a.x * 650.0);
  vec2 q = vec2(a.x + a.y, abs(a.x - a.y)) * 0.7071;
  float diagonal = max(0.0, 1.0 - q.x / (r * 0.4)) * exp(-q.y * 800.0);
  return axes + diagonal * 0.6 + exp(-length(d) * 180.0) * 1.5;
}

/** A colour of the rainbow, k in 0..1 going round it. */
vec3 hue(float k) { return clamp(abs(fract(k + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }

/**
 * Raindrops on the glass at n: how far each bends the picture seen through it (xy, shares of the width) and how much of a drop is here
 * (z). Still drops of two sizes, each a small lens showing the picture behind it turned over; a few run down, leaving a wet trail.
 */
vec3 rain(vec2 n) {
  vec2 p = n * vec2(1.0, uAspect);
  vec3 drop = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float size = layer == 0 ? 0.055 : 0.1;
    vec2 at = p / size;
    vec2 cell = floor(at);
    if (hash(cell + float(layer) * 17.0 + uSeed * 3.0) < 0.55) continue;
    vec2 middle = cell + 0.3 + 0.4 * vec2(hash(cell * 1.3 + 4.1), hash(cell * 2.7 + 1.9));
    float r = 0.12 + 0.16 * hash(cell * 3.1 + 7.7);
    vec2 d = (at - middle) / r * vec2(1.0, 0.88);
    float q = dot(d, d);
    if (q < 1.0) drop = vec3(-d * r * size * 2.2, max(drop.z, 1.0 - smoothstep(0.75, 1.0, q)));
  }
  float lane = 0.085;
  float column = floor(p.x / lane);
  if (hash(vec2(column, 5.3) + uSeed) > 0.62) {
    float speed = 0.1 + 0.18 * hash(vec2(column, 9.1));
    float y = fract(hash(vec2(column, 2.2)) + uTime * speed) * (uAspect + 0.3) - 0.15;
    float x = (column + 0.3 + 0.4 * hash(vec2(column, 1.1))) * lane + 0.003 * sin(p.y * 38.0 + column);
    vec2 d = (p - vec2(x, y)) / vec2(0.011, 0.015);
    float q = dot(d, d);
    if (q < 1.0) drop = vec3(-d * 0.018, 1.0 - smoothstep(0.75, 1.0, q));
    float behind = y - p.y;
    if (behind > 0.0 && behind < 0.22) drop.z = max(drop.z, (1.0 - behind / 0.22) * (1.0 - smoothstep(0.0015, 0.004, abs(p.x - x))) * 0.6);
  }
  return drop;
}

void main(void) {
  vec2 n = vTextureCoord / frameMax();
  vec2 grid = vec2(1080.0, 1920.0) / max(uPixel, 1.0);
  vec2 block = n;
  if (uPixel > 0.0) n = (floor(n * grid) + 0.5) / grid;
  float frame = floor(uTime * 30.0);
  // Tape: a band rolls down the picture, and a heavy hit tears another; both drag the lines sideways.
  float band = (1.0 - smoothstep(0.0, 0.035, abs(n.y - fract(uTime * 0.09 + uSeed * 0.37)))) * uTracking;
  float tear = uTear * (1.0 - smoothstep(0.0, 0.07, abs(n.y - fract(uSeed * 0.71 + frame * 0.137))));
  float dx = (hash(vec2(floor(n.y * 270.0), frame)) - 0.5) * 0.03 * (band + tear) + sin(n.y * 90.0 + uTime * 5.0) * 0.0005 * uTracking;
  // A worn tape: the head switching tears the last lines sideways, and the whole picture jitters up and down a little.
  float head = smoothstep(0.955, 0.985, n.y) * uWarble;
  dx += head * (hash(vec2(floor(n.y * 480.0), frame)) - 0.3) * 0.05;
  vec2 m = n;
  // The glitch's small pieces, each in or out at every tick (about twelve a second), more of them just after the beat.
  if (glitchIs(6.0)) m = fract(m * 2.0);
  float bar = 0.0;
  if (piece(3.0, 0.5)) {
    // A thick tracking bar: a band of the picture thrown sideways, burnt orange.
    float y = 0.1 + 0.8 * gh(31.0);
    if (abs(n.y - y) < 0.0175 + 0.02 * gh(32.0)) {
      bar = 1.0;
      m.x += (gh(33.0) - 0.5) * 0.12;
    }
  }
  if (piece(6.0, 0.35)) {
    // A tear: bands of blocks thrown sideways, as a broken video stream does.
    vec2 block = floor(n * vec2(4.0, 26.0));
    if (hash(block + gh(61.0) * 91.0) > 0.55) m.x += (hash(block.yx + gh(62.0) * 37.0) - 0.5) * 0.3 * uGlitchK;
  }
  float square = 0.0;
  if (piece(2.0, 0.25)) {
    // Three small square windows along the top, each of another part of the picture, edged in white.
    vec2 cell = vec2(0.2, 0.2 / uAspect);
    for (int i = 0; i < 3; i++) {
      vec2 q = (n - vec2(0.1 + float(i) * 0.3, 0.05)) / cell;
      if (all(greaterThanEqual(q, vec2(0.0))) && all(lessThanEqual(q, vec2(1.0)))) {
        vec2 edge = min(q, 1.0 - q);
        square = min(edge.x, edge.y) < 0.03 ? 2.0 : 1.0;
        m = vec2(0.25 + 0.25 * float(i), 0.3 + 0.3 * gh(21.0 + float(i))) + (q - 0.5) * vec2(0.4, 0.4 / uAspect);
      }
    }
  }
  vec2 s = camera(m) + vec2(dx, (hash(vec2(frame, 3.7)) - 0.5) * 0.003 * uWarble);
  vec3 wet = vec3(0.0);
  if (uRain > 0.0) {
    wet = rain(block);
    s += wet.xy * vec2(1.0, 1.0 / uAspect) * uRain;
  }

  vec3 c;
  float zoomBlur = uZoomBlur + uPulse * 0.018;
  float moving = abs(uWhip) + zoomBlur;
  if (moving > 0.0005) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 9; i++) {
      float k = float(i) / 8.0 - 0.5;
      sum += pick(s + vec2(k * abs(uWhip), 0.0) + (s - 0.5) * k * zoomBlur);
    }
    c = sum / 9.0;
  } else if (uSoften > 0.0) {
    c = (pick(s - vec2(uSoften, 0.0)) + pick(s) * 2.0 + pick(s + vec2(uSoften, 0.0))) / 4.0;
  } else {
    c = pick(s);
  }
  if (uEdgeBlur > 0.0) {
    // A tilt-shift: soft above and below, sharp across the middle.
    float e = smoothstep(0.12, 0.45, abs(n.y - 0.5)) * uEdgeBlur;
    if (e > 0.0002) {
      vec3 sum = c;
      for (int i = 1; i <= 4; i++) {
        float k = float(i) / 4.0;
        sum += pick(s + vec2(0.0, e * k)) + pick(s - vec2(0.0, e * k));
      }
      c = sum / 9.0;
    }
  }
  if (uChroma > 0.0) {
    vec2 o = vec2(uChroma / 1080.0, 0.0);
    c.r = mix(c.r, pick(s + o).r, 0.85);
    c.b = mix(c.b, pick(s - o).b, 0.85);
  }
  if (uRain > 0.0) {
    // Between the drops the glass is misted, the picture behind it soft; each drop is clear, and darker round its rim.
    vec3 fog = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      float a = float(i) * 1.0472;
      fog += pick(s + vec2(cos(a), sin(a) / uAspect) * 0.007);
    }
    fog = (fog / 6.0 + c) * 0.5;
    c = mix(mix(c, fog, 0.75 * uRain), c * 1.08, wet.z);
    c *= 1.0 - 0.9 * wet.z * (1.0 - wet.z) * uRain;
  }
  if (uBokeh > 0.0) {
    // Out-of-focus lights: soft discs in the colours of the picture's bright parts, drifting slowly up, each brighter at its rim.
    float size = 0.17;
    vec2 at = block * vec2(1.0, uAspect) / size + vec2(0.0, uTime * 0.06);
    vec2 home = floor(at);
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 cell = home + vec2(float(x), float(y));
        if (hash(cell * 1.9 + uSeed) < 0.35) continue;
        vec2 middle = cell + vec2(hash(cell * 1.7 + 3.3), hash(cell * 2.9 + 1.1));
        float r = 0.28 + 0.3 * hash(cell * 4.3 + 0.7);
        // The disc is the brightest light anywhere under it, thrown out of focus: five points across it are read, the brightest kept.
        vec2 seen = (middle - vec2(0.0, uTime * 0.06)) * size / vec2(1.0, uAspect);
        vec2 reach = vec2(r * size * 0.6, r * size * 0.6 / uAspect);
        vec3 light = pick(camera(seen));
        for (int k = 0; k < 4; k++) {
          float a = float(k) * 1.5708 + 0.6;
          vec3 near = pick(camera(seen + vec2(cos(a), sin(a)) * reach));
          if (dot(near, vec3(0.299, 0.587, 0.114)) > dot(light, vec3(0.299, 0.587, 0.114))) light = near;
        }
        float bright = max(light.r, max(light.g, light.b));
        // Lights, not a bright sky: a disc needs a strong colour that is also bright.
        float on = smoothstep(0.4, 0.8, bright) * smoothstep(0.15, 0.4, dot(light, vec3(0.299, 0.587, 0.114)));
        if (on <= 0.0) continue;
        float d = length(at - middle);
        float disc = 1.0 - smoothstep(r * 0.86, r, d);
        float rim = smoothstep(r * 0.6, r * 0.95, d) * disc;
        c += light / max(bright, 0.05) * (disc * 0.22 + rim * 0.14) * on * uBokeh;
      }
    }
  }
  vec3 fringe = vec3(0.0);
  if (uPrism > 0.0) {
    // A prism filter: towards the edges each colour of the picture is seen a little apart from the others, so outlines go rainbow.
    vec2 d = s - 0.5;
    float edge = smoothstep(0.3, 1.0, length(n - 0.5) * 2.0);
    if (edge > 0.0) {
      vec3 sum = vec3(0.0);
      vec3 weight = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        float k = float(i) / 5.0;
        vec3 tint = hue(k * 0.8);
        sum += pick(s + d * (k - 0.5) * 0.06 * uPrism) * tint;
        weight += tint;
      }
      fringe = (sum / weight - c) * edge * 1.6;
    }
  }
  if (glitchIs(3.0) || glitchIs(6.0)) {
    // The colours thrown far apart sideways.
    vec2 o = vec2((glitchIs(3.0) ? 0.03 : 0.012) * uGlitchK, 0.0);
    c.r = pick(s + o).r;
    c.b = pick(s - o).b;
  }
  float echo = 0.0;
  if (piece(5.0, 0.45)) {
    // A ghost of the picture beside itself, to one side, laid over it in cyan.
    float side = gh(52.0) < 0.5 ? -1.0 : 1.0;
    echo = smoothstep(0.25, 0.9, dot(pick(s + vec2(side * (0.03 + 0.04 * gh(51.0)), 0.0)), vec3(0.299, 0.587, 0.114)));
  }
  if (uPulse > 0.0) {
    // Colours split outward from the middle, most at the edges, as a lens does.
    vec2 spread = (s - 0.5) * uPulse * 0.022;
    c.r = pick(s + spread).r;
    c.b = pick(s - spread).b;
  }
  if (uSharpen > 0.0) {
    vec2 px = vec2(1.5 / 1080.0, 1.5 / 1920.0);
    vec3 around = (pick(s + vec2(px.x, 0.0)) + pick(s - vec2(px.x, 0.0)) + pick(s + vec2(0.0, px.y)) + pick(s - vec2(0.0, px.y))) / 4.0;
    c += (c - around) * uSharpen * 2.0;
  }
  vec3 glow = vec3(0.0);
  if (uHalation > 0.0 || uMist > 0.0) {
    vec3 soft = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec3 near = pick(s + vec2(cos(a), sin(a) / uAspect) * 0.014);
      glow += max(near - 0.6, 0.0);
      soft += near;
    }
    glow /= 8.0;
    // A mist filter: what is brighter around a point spills softly over it, so lights bloom into the dark.
    c += max(soft / 8.0 - c, 0.0) * uMist;
  }
  vec3 flare = vec3(0.0);
  // Each pixel samples the lens light a little further along than its neighbour, so the steps between samples melt into one streak.
  float jitter = hash(gl_FragCoord.xy + frame * 1.7);
  if (uStreak > 0.0) {
    // Anamorphic streaks: the brightest lights drawn out sideways in their own colour, fading along.
    for (int i = 0; i < 12; i++) {
      float k = (float(i) + jitter) / 12.0;
      vec2 o = vec2(k * 0.16, 0.0);
      flare += (max(pick(s + o) - 0.8, 0.0) + max(pick(s - o) - 0.8, 0.0)) * (1.0 - k) * (1.0 - k);
    }
    flare *= uStreak * 0.9;
  }
  if (uStar > 0.0) {
    // A star filter: four short points on every bright light, across and up and down.
    vec3 star = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float k = (float(i) + jitter) / 8.0;
      vec2 x = vec2(k * 0.035, 0.0);
      vec2 y = vec2(0.0, k * 0.035 / uAspect);
      star += (max(pick(s + x) - 0.8, 0.0) + max(pick(s - x) - 0.8, 0.0) + max(pick(s + y) - 0.8, 0.0) + max(pick(s - y) - 0.8, 0.0)) * pow(1.0 - k, 2.0);
    }
    flare += star * uStar * 1.2;
  }
  if (uSparkle > 0.0) {
    // Glitter: in each cell of a loose grid the brightest of four points of the picture is tried for a sparkle now and then; on a bright
    // one it twinkles, swelling and fading in under a second, in its own time, so a few are always coming and going. Its rays reach into
    // the cells beside it.
    float size = 0.05;
    vec2 at = block * vec2(1.0, uAspect) / size;
    vec2 home = floor(at);
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 cell = home + vec2(float(x), float(y));
        float life = 0.55 + 0.6 * hash(cell * 1.31 + uSeed);
        float t = uTime / life + hash(cell * 0.73 + uSeed * 7.0);
        float turn = floor(t);
        if (hash(cell + turn * 3.17) > 0.88) continue;
        vec2 point = cell;
        float bright = -1.0;
        for (int k = 0; k < 4; k++) {
          vec2 cand = cell + vec2(hash(cell * 1.7 + turn + float(k) * 5.3), hash(cell * 2.3 + turn * 1.9 + float(k) * 3.1));
          float l = dot(pick(camera(cand * size / vec2(1.0, uAspect))), vec3(0.299, 0.587, 0.114));
          if (l > bright) {
            bright = l;
            point = cand;
          }
        }
        float on = smoothstep(0.5, 0.8, bright) * sin(fract(t) * 3.14159);
        if (on <= 0.0) continue;
        vec2 d = (at - point) * size;
        flare += vec3(1.0, 0.94, 0.98) * twinkle(d, (0.018 + 0.027 * hash(cell * 4.1 + turn)) * on) * on * uSparkle;
      }
    }
  }
  float heat = 0.0;
  if (uTrails > 0.0) {
    // Light trails: the brightest parts dragged out both ways, each row its own length, jumping twelve times a second.
    float step12 = floor(uTime * 12.0);
    float row = floor(n.y * 360.0);
    float reach = uTrails * (0.55 + 0.45 * hash(vec2(row, step12)));
    vec2 wave = vec2(0.0, (hash(vec2(row * 0.37, step12 + 5.0)) - 0.5) * 0.003);
    heat = smoothstep(0.72, 0.98, dot(pick(s), vec3(0.299, 0.587, 0.114))) * 0.6;
    for (int i = 1; i <= 12; i++) {
      float k = float(i) / 12.0;
      vec2 o = vec2(k * reach, 0.0) + wave * k;
      float bright = max(dot(pick(s + o), vec3(0.299, 0.587, 0.114)), dot(pick(s - o), vec3(0.299, 0.587, 0.114)));
      heat = max(heat, smoothstep(0.72, 0.98, bright) * pow(1.0 - k, 0.8));
    }
  }

  c *= uExposure;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, uSaturation);
  c += vec3(uShR, uShG, uShB) * (1.0 - l) * (1.0 - l) * 1.6 + vec3(uHiR, uHiG, uHiB) * l * l * 1.6;
  c = (c - 0.5) * uContrast + 0.5;
  c = max(c - uCrush, 0.0) / (1.0 - uCrush);
  c = uLift + c * (1.0 - uLift);
  c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), uMono);
  // A grade's tone, after the blacks are crushed: a gain from the shadows' colour to the highlights', so black stays black.
  c *= mix(vec3(uTsR, uTsG, uTsB), vec3(uThR, uThG, uThB), clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0));
  c += glow * vec3(uHaR, uHaG, uHaB) * uHalation * 2.5;
  c += flare * 1.6;
  if (uPrism > 0.0) {
    // The prism's rainbow after the grade, so a near-monochrome grade keeps it; and a faint second picture beside the first, in rainbow light.
    vec3 ghost = max(pick(s + vec2(0.06, 0.018) * uPrism) - 0.45, 0.0);
    c += fringe + ghost * hue(n.y * 1.4 + uTime * 0.04) * 0.9 * smoothstep(0.2, 0.9, length(n - 0.5) * 2.0) * uPrism;
  }
  if (uTrails > 0.0) {
    // The picture a little darker under the fire, which runs red at its tips, gold, then white at its core.
    // A picture already bright there takes little of it, so daylight is not burnt orange all over.
    vec3 fire = vec3(smoothstep(0.0, 0.4, heat), smoothstep(0.2, 0.75, heat) * 0.85, smoothstep(0.6, 1.0, heat) * 0.9);
    float under = dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
    c = c * 0.8 + fire * 1.25 * (1.0 - 0.75 * under);
  }
  if (glitchIs(1.0)) {
    c = mix(c, 1.0 - clamp(c, 0.0, 1.0), uGlitchK);
  } else if (glitchIs(2.0)) {
    c = mix(c, thermal(dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114))), uGlitchK);
  } else if (glitchIs(4.0)) {
    // The scanner: the picture negative above its line, and the line itself burning orange.
    if (n.y < uGlitchAt) c = mix(c, 1.0 - clamp(c, 0.0, 1.0), uGlitchK);
    c += vec3(1.0, 0.45, 0.1) * exp(-abs(n.y - uGlitchAt) * 260.0) * 1.4 * uGlitchK;
  } else if (glitchIs(8.0)) {
    // The frame in two down a line: to one side a hard cyan, the other as it is.
    float at = 0.3 + 0.3 * uGlitchAt;
    if ((n.x - at) * (fract(uGlitchAt * 5.0) < 0.5 ? 1.0 : -1.0) > 0.0) {
      float lum = dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
      c = mix(c, vec3(0.1, 0.75, 1.0) * smoothstep(0.12, 0.75, lum) * 1.4 + vec3(0.0, 0.04, 0.12), uGlitchK);
    }
  } else if (glitchIs(9.0)) {
    // Three columns: yellow, the picture as it is, green negative.
    float lum = dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114));
    if (n.x < 0.3) c = mix(c, vec3(1.0, 0.88, 0.2) * (0.2 + lum * 1.1), uGlitchK);
    else if (n.x > 0.7) c = mix(c, (1.0 - clamp(c, 0.0, 1.0)) * vec3(0.45, 1.0, 0.55), uGlitchK);
  }
  if (uGlitchK > 0.0) {
    c = 1.0 - (1.0 - clamp(c, 0.0, 1.0)) * (1.0 - vec3(0.15, 0.6, 1.0) * echo * 0.75 * uGlitchK);
    if (piece(1.0, 0.5)) {
      // A narrow box of the picture in hard black-and-white negative.
      vec2 lo = vec2(0.12 + 0.6 * gh(11.0), 0.15 + 0.3 * gh(13.0));
      vec2 q = (n - lo) / vec2(0.12 + 0.12 * gh(12.0), 0.45);
      if (all(greaterThanEqual(q, vec2(0.0))) && all(lessThanEqual(q, vec2(1.0)))) {
        c = vec3(1.0 - smoothstep(0.15, 0.85, dot(clamp(c, 0.0, 1.0), vec3(0.299, 0.587, 0.114))));
      }
    }
    if (bar > 0.0) c = clamp(c, 0.0, 1.0) * vec3(1.0, 0.55, 0.2) * 1.3 + vec3(0.25, 0.07, 0.0);
    if (square > 1.5) c = vec3(1.0);
    for (int i = 0; i < 2; i++) {
      // Thin lines across, broken into red, green and cyan.
      float k = float(i);
      if (!piece(4.0 + k * 0.5, 0.9) || abs(n.y - gh(41.0 + k)) > 0.0013) continue;
      float segment = floor(n.x * 7.0 + gh(43.0 + k) * 7.0);
      float which = mod(segment, 3.0);
      if (hash(vec2(segment, uGlitchTick + k)) > 0.25) c = which < 1.0 ? vec3(1.0, 0.15, 0.2) : which < 2.0 ? vec3(0.2, 1.0, 0.4) : vec3(0.2, 0.9, 1.0);
    }
  }

  if (uLeak > 0.0) {
    vec2 q = (n - vec2(uLeakX, 0.38)) * vec2(1.0, 0.55);
    vec3 burn = vec3(uLkR, uLkG, uLkB) * uLeak * (exp(-dot(q, q) * 7.0) * 0.95 + 0.22 * (1.0 - n.x));
    c = 1.0 - (1.0 - clamp(c, 0.0, 1.0)) * (1.0 - clamp(burn, 0.0, 1.0));
  }
  if (uPixel > 0.0) {
    // The pixel filter's fewer colours, and the faint dark grid between its blocks.
    c = floor(clamp(c, 0.0, 1.0) * 12.0 + 0.5) / 12.0;
    vec2 f = fract(block * grid);
    c *= 1.0 - 0.16 * step(1.0 - 1.4 / uPixel, max(f.x, f.y));
  }
  if (uGrain > 0.0) {
    float g = hash((uPixel > 0.0 ? floor(block * grid) : floor(gl_FragCoord.xy / uScale / uGrainSize)) + frame * vec2(17.0, 31.0)) - 0.5;
    float mid = 1.0 - abs(dot(c, vec3(0.299, 0.587, 0.114)) - 0.5) * 1.2;
    c += g * uGrain * (0.6 + 0.6 * mid);
  }
  if (uDust > 0.0) {
    // Dust on the film, new every other frame: a few specks, dark or light, and now and then a fine scratch down the picture.
    float step15 = floor(uTime * 15.0);
    vec2 cell = floor(n * vec2(270.0, 480.0));
    if (hash(cell + step15 * vec2(7.13, 3.31)) > 1.0 - 0.00018 * uDust) c = hash(cell.yx + step15) > 0.4 ? c * 0.3 : c + 0.45;
    float scratchX = hash(vec2(step15, 9.1));
    if (hash(vec2(step15, 4.4)) < 0.3 * uDust && abs(n.x - scratchX) < 0.0007) c = c * 0.6 + 0.12;
  }
  if (head > 0.0) {
    c = mix(c, vec3(hash(vec2(floor(n.x * 300.0), frame + floor(n.y * 480.0)))), head * 0.35);
  }
  if (uTracking > 0.0) {
    c *= 1.0 - uScan * 0.5 * (1.0 + sin(gl_FragCoord.y / uScale * 1.5708));
    c += (band * 0.07 + tear * 0.14) * hash(vec2(floor(n.x * 400.0), frame + floor(n.y * 300.0)));
  }
  vec2 v = (n - 0.5) * vec2(1.0, 0.75);
  c *= 1.0 - smoothstep(0.25, 0.8, length(v)) * uVignette;
  c = mix(c, uFlash > 0.0 ? vec3(uFlR, uFlG, uFlB) : vec3(0.0), abs(uFlash));
  if (uGate > 0.0) {
    // The Super 8 gate: black round the picture, its corners rounded, its edge a little soft.
    vec2 g = (n - 0.5) * vec2(1.0, uAspect);
    vec2 inner = vec2(0.5 - 0.035, (0.5 - 0.022) * uAspect);
    float r = 0.07;
    vec2 q = abs(g) - inner + r;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    c *= mix(1.0, 1.0 - smoothstep(-0.004, 0.003, d), uGate);
  }
  finalColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

const WHITE = [1, 1, 1] as const;
const LEAK = [1, 0.45, 0.14] as const;

const NAMES = [
  'uTime', 'uSeed', 'uAspect', 'uZoom', 'uShiftX', 'uShiftY', 'uRotate', 'uWhip', 'uZoomBlur', 'uBarrel',
  'uExposure', 'uContrast', 'uSaturation', 'uLift', 'uCrush', 'uShR', 'uShG', 'uShB', 'uHiR', 'uHiG', 'uHiB', 'uMono',
  'uTsR', 'uTsG', 'uTsB', 'uThR', 'uThG', 'uThB',
  'uHalation', 'uHaR', 'uHaG', 'uHaB', 'uGrain', 'uGrainSize', 'uChroma', 'uTracking', 'uScan', 'uSoften', 'uSharpen',
  'uVignette', 'uFlash', 'uLeak', 'uLeakX', 'uTear', 'uPulse', 'uGate', 'uEdgeBlur', 'uFlR', 'uFlG', 'uFlB', 'uScale',
  'uTrails', 'uGlitch', 'uGlitchK', 'uGlitchAt', 'uGlitchTick', 'uGlitchDense',
  'uStreak', 'uStar', 'uMist', 'uDust', 'uWarble', 'uLkR', 'uLkG', 'uLkB', 'uSparkle', 'uPixel',
  'uRain', 'uBokeh', 'uPrism',
] as const;

/** The REC display's face: a pixel face of the catalogue, loaded with the card's own (pack-renderer.ts). */
export const REC_FONT = 'Silkscreen';
const REC_MARGIN = 72;

export type PresetPass = {
  /** The picture through the preset at this moment; the texture it returns is the pass's own, redrawn every call. */
  draw(picture: Texture, frame: PresetFrame, ms: number, seed: number, renderer: Renderer): Texture;
  destroy(): void;
};

/** The palette (lyric colours) of a black-and-white picture is read from a grey copy of it, so the words do not pick a colour it no longer has. */
const greyCopies = new Map<string, HTMLCanvasElement>();
function greyOf(key: string, canvas: HTMLCanvasElement) {
  let grey = greyCopies.get(key);
  if (!grey) {
    grey = document.createElement('canvas');
    grey.width = canvas.width;
    grey.height = canvas.height;
    const context = grey.getContext('2d');
    if (context) {
      context.filter = 'grayscale(1) contrast(1.4)';
      context.drawImage(canvas, 0, 0);
    }
    greyCopies.set(key, grey);
    if (greyCopies.size > 64) greyCopies.delete(greyCopies.keys().next().value!);
  }
  return grey;
}

/** `resolution`: the renderer's (below 1 for the preview, which draws fewer pixels). */
export function createPresetPass(resolution = 1): PresetPass {
  const group = new UniformGroup(Object.fromEntries(NAMES.map(name => [name, { value: 0, type: 'f32' as const }])));
  const filter = new Filter({ glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'edit-preset' }), resources: { presetUniforms: group }, resolution: 'inherit' });
  const sprite = new Sprite();
  sprite.filters = [filter];
  // The preview's pass is a smaller picture, not a lower resolution one: drawing masked lyrics after a pass of another resolution clips them wrong.
  const target = RenderTexture.create({ width: Math.round(WIDTH * resolution), height: Math.round(HEIGHT * resolution), resolution: 1 });

  const rec = new Container();
  const dot = new Graphics();
  const style = { fontFamily: `${REC_FONT}, monospace`, fontWeight: '700' as const, fontSize: 46, fill: '#f4f4f0', dropShadow: { color: '#000000', alpha: 0.6, distance: 3, blur: 0, angle: Math.PI / 4 } };
  const recLabel = new Text({ text: 'REC', style, resolution: 1 });
  const time = new Text({ text: '', style: { ...style, fontSize: 40 }, resolution: 1 });
  const date = new Text({ text: '', style: { ...style, fontSize: 40 }, resolution: 1 });
  recLabel.position.set(REC_MARGIN + 46, REC_MARGIN);
  time.anchor.set(1, 1);
  date.anchor.set(1, 1);
  time.position.set(WIDTH - REC_MARGIN, HEIGHT - REC_MARGIN - 52);
  date.position.set(WIDTH - REC_MARGIN, HEIGHT - REC_MARGIN);
  rec.addChild(dot, recLabel, time, date);
  rec.scale.set(resolution);

  return {
    draw(picture, frame, ms, seed, renderer) {
      const { look } = frame;
      Object.assign(group.uniforms, {
        uTime: ms / 1000, uSeed: (seed % 1000) / 1000, uAspect: HEIGHT / WIDTH, uScale: resolution,
        uZoom: frame.zoom, uShiftX: frame.shiftX, uShiftY: frame.shiftY, uRotate: frame.rotate,
        uWhip: frame.whipBlur, uZoomBlur: frame.zoomBlur, uBarrel: look.barrel,
        uExposure: look.exposure, uContrast: look.contrast, uSaturation: look.saturation, uLift: look.lift, uCrush: look.crush,
        uShR: look.shadow[0], uShG: look.shadow[1], uShB: look.shadow[2],
        uHiR: look.highlight[0], uHiG: look.highlight[1], uHiB: look.highlight[2], uMono: look.mono,
        uTsR: (look.toneShadow ?? WHITE)[0], uTsG: (look.toneShadow ?? WHITE)[1], uTsB: (look.toneShadow ?? WHITE)[2],
        uThR: (look.toneHighlight ?? WHITE)[0], uThG: (look.toneHighlight ?? WHITE)[1], uThB: (look.toneHighlight ?? WHITE)[2],
        uHalation: look.halation, uHaR: look.halationTint[0], uHaG: look.halationTint[1], uHaB: look.halationTint[2],
        uGrain: look.grain, uGrainSize: look.grainSize, uChroma: look.chroma, uTracking: look.tracking, uScan: look.scan,
        uSoften: look.soften, uSharpen: look.sharpen, uVignette: look.vignette,
        uFlash: frame.flash, uLeak: frame.leak, uLeakX: frame.leakX, uTear: frame.tear, uPulse: frame.pulse, uGate: look.gate,
        uEdgeBlur: look.edgeBlur, uFlR: frame.flashTint[0], uFlG: frame.flashTint[1], uFlB: frame.flashTint[2],
        uTrails: frame.trails, uGlitch: frame.glitch, uGlitchK: frame.glitchK, uGlitchAt: frame.glitchAt,
        uGlitchTick: frame.glitchTick, uGlitchDense: frame.glitchDense,
        uStreak: look.streak ?? 0, uStar: look.star ?? 0, uMist: look.mist ?? 0, uDust: look.dust ?? 0, uWarble: look.warble ?? 0,
        uLkR: (look.leakTint ?? LEAK)[0], uLkG: (look.leakTint ?? LEAK)[1], uLkB: (look.leakTint ?? LEAK)[2],
        uSparkle: look.sparkle ?? 0, uPixel: look.pixel ?? 0, uRain: look.rain ?? 0, uBokeh: look.bokeh ?? 0, uPrism: look.prism ?? 0,
      });
      sprite.texture = picture;
      sprite.width = target.width;
      sprite.height = target.height;
      renderer.render({ container: sprite, target, clear: true });
      if (frame.rec) {
        dot.clear();
        recLabel.text = frame.rec.label;
        recLabel.x = frame.rec.label === 'REC' ? REC_MARGIN + 46 : REC_MARGIN;
        if (frame.rec.dot) {
          dot.circle(REC_MARGIN + 16, REC_MARGIN + 24, 15);
          dot.fill({ color: 0xe8202a });
        }
        if (frame.rec.play) {
          const left = REC_MARGIN + recLabel.width + 18;
          dot.poly([left + 3, REC_MARGIN + 9, left + 33, REC_MARGIN + 26, left + 3, REC_MARGIN + 43]);
          dot.fill({ color: 0x000000, alpha: 0.6 });
          dot.poly([left, REC_MARGIN + 6, left + 30, REC_MARGIN + 23, left, REC_MARGIN + 40]);
          dot.fill({ color: 0xf4f4f0 });
        }
        time.text = frame.rec.time;
        date.text = frame.rec.date;
        renderer.render({ container: rec, target, clear: false });
      }
      // The lyric colours are read from the picture as it was (a grey copy for black and white): the pass itself cannot be read back.
      const reference = references.get(picture) ?? { key: `uid:${picture.uid}`, canvas: picture.source.resource as HTMLCanvasElement };
      references.set(target, look.mono >= 0.5 ? { key: `${reference.key}|grey`, canvas: greyOf(reference.key, reference.canvas) } : reference);
      return target;
    },
    destroy() {
      sprite.filters = [];
      filter.destroy();
      sprite.destroy();
      rec.destroy({ children: true });
      target.destroy(true);
    },
  };
}
