/**
 * Creatives Pack renderer — Pixi WebGL designs into an offscreen canvas,
 * then blits into card/export canvases (2D). Never attaches WebGL to every card
 * (that froze the page with multiple contexts).
 *
 * Looks (Shaders.com recipes) are baked OFFLINE by the Look Lab into static JPEGs;
 * this file only loads them as textures. No WebGPU / Shaders in the browser.
 * A person's own picture (Our photography, Riso, Window, the treatments) is loaded from `photoUrl`: a link in the browser, a page the worker serves in the cloud.
 */
// Pixi would fetch its WebGL renderer and browser setup only when the first card is drawn; loaded with the page instead,
// a tab opened before a deploy never asks for files the deploy has since removed.
import { PULISE_SET_IDS } from './pack-pulise';
import { stutterSourceMs } from './pack-stutter';
import 'pixi.js/browser';
import { Application, Assets, ColorMatrixFilter, Rectangle, Texture, WebGLRenderer } from 'pixi.js';
import { FULL_CLIP_MS, HEIGHT, WIDTH, type ImpactMusic, type LyricCue } from './composition';
import { NO_WEBGL } from './friendly-error';
import { ensureFonts, type AdFont, type AdLayout } from './ad-fonts';
import type { AdPunchStyle } from './ad-punch';
import { activePackCopy, packReaction, packWordEnter } from './pack-copy';
import { createPackScene } from './pack-scenes';
import { TYPEWRITER_FONT } from './pack-typewriter';
import { SCREENSHOT_FONT } from './pack-screenshot';
import { isLiveLook, type LiveLookId } from './live-look-deal';
import { photoEffectUrl } from './pack-looks';
import { typeFamilies, type TypeStyleId } from './pack-type';
import { calmBeat, gradeMatrix, type MoodGrade } from './mood-grade';
import type { DustColors } from './dust-colors';
import { airDust, dustWordAt, type DustPoints } from './pack-dust';
import { loadMotion, motionLive, type Motion } from './pack-motion';
import { clearReelPictures, loadReel, noteLinks, readyToPlay, reelKey, warmStills, type Reel, type ReelSource } from './pack-reel';
import { planCuts, sourceMsAt, sourceRateAt, type Cut, type Shot } from './pack-cuts';
import type { ReelPin } from './pack-director';
import { plateCutoutUrl, plateUrl } from './punch-plates';
import { risoInkSetById } from './riso-look';
import { prepareRisoFrame, prepareRisoPhoto, type RisoPhoto } from './riso-photo';
import { WINDOW_PALETTE_IDS } from './window-look';
import type { WindowMode } from './window-deal';
import { DRAWN_SCREENS, SILHOUETTE_IDS, SILHOUETTE_SCREENS, isDrawnFigure, silhouetteUrl } from './silhouette';
import { isTreatmentId, isTreatmentVariant, type TreatmentId } from './treatment-deal';
import { bentoTiles } from './pack-treatment';
import { DISSOLVE_MS, TRANSITION, isPresetId, isPresetTake, presetRhythm, type PresetId } from './edit-presets';
import { fitTreatment, playDisplay, presetFrame, presetStepMs, type PresetFrame } from './preset-motion';
import { isCardTechnique, withTechnique, type CardTechnique } from './camera-techniques';
import { gradeColourOnly, gradeLeaks, gradeShowsPlay, isGenreGradeId, isPixelSize, withGenreGrade, type GenreGradeId, type PixelSize } from './genre-grades';
import { BLUR_DISSOLVE_MS, glassLook, isNightFx, type NightFx } from './night-fx';
import { PICTURE_BODY_MS, bodyWithin, fetchFresh } from './fetch-fresh';
import { REC_FONT, createPresetPass, type PresetPass } from './pack-preset';
import type { TypeEmphasis, TypeFinish } from './type-finish';

/** Shelf card / live preview size (9× fewer pixels than the 1080×1920 export frame). */
export const PREVIEW_WIDTH = 360;
export const PREVIEW_HEIGHT = 640;
/**
 * The shelf draws its frames at half the export's size: twice the card's pixels, a quarter of the export's work, so a slow laptop still
 * plays the card as video. The cloud draws at full size.
 */
const PREVIEW_DRAW_SCALE = 0.5;
/** Bento's other tiles are a part of the frame: their preset pass draws this share of the pixels of the first's. */
const TILE_SCALE = 0.5;

export type PackRendererOpts = {
  /** How long the creative is: the clip's length (15 s, or all of a shorter song); 15 s when absent. The cloud sets it from the audio it is sent. */
  durationMs?: number;
  style: AdPunchStyle;
  font: AdFont;
  fontSecondary: AdFont;
  layout: AdLayout;
  cues: readonly LyricCue[];
  music: ImpactMusic | null;
  /** Riso and Window: an approved photo (and its cut-out), found the same way in the browser and in the cloud. Dust takes no picture at all. */
  plateId?: string;
  /** Our photography and Window: one baked effect on our approved photo, found the same way. */
  effectId?: string;
  /** Or the person's own picture, which replaces ours. Riso: a photo with its cut-out, or a clip printed whole-frame. Our photography: a photo, or a clip drawn plain. Window: a photo with its cut-out (used only when the card has her in front), or a clip drawn plain. */
  photoUrl?: string;
  cutoutUrl?: string;
  motionUrl?: string;
  /** A clip's shots (start and end, in ms of the clip) and which arrangement of them this card plays. */
  motionShots?: readonly Shot[];
  /**
   * The Director's reel: several of our library's pictures and clips edited together to the music (`pack-director.ts`), instead of one picture.
   * Our photography, its live looks and Riso (whole-frame) draw it; it replaces `plateId`, `effectId` and the picture or clip of one.
   */
  reel?: readonly ReelSource[];
  /** Clips of `reel` held under the sung lines that name what they show (`ReelPin`); sent only with lyrics on. */
  reelPins?: readonly ReelPin[];
  /** A Wild Card: the clip of `reel` the edit opens on, its last moments (`planReel`), and is never shown again in it. */
  reelOpener?: number;
  /** One take: `reel` is one clip, played through with no cut, looped when shorter than the card (`planReel`). */
  oneTake?: boolean;
  /** Each clip's piece played once: its cut ends where the piece does, and the next clip takes over (`planReel`). */
  noLoop?: boolean;
  /** The picture as filmed in the genre grade's colour alone, cut in the preset's rhythm: no camera, technique, lens, texture or tape. */
  colourOnly?: boolean;
  /** A Wild Card: the edit preset's cuts alone (`cutOnly`), as if the footage were only cut together: no camera, technique, colour or texture. */
  plainLook?: boolean;
  cutSeed?: number;
  typeStyle?: TypeStyleId;
  /** How the lyric letters are finished (type-finish.ts), and the song's colour for a picture with none. Solid, and no colour, when absent. */
  typeFinish?: TypeFinish;
  typeAccent?: string;
  /** How the line's key word is set apart (two-tone or mixed serif); absent, the sung word is lit. */
  typeEmphasis?: TypeEmphasis;
  /** Our photography: a live look drawn on the person's own or our library picture (not on a baked effect, which is already a look). */
  look?: LiveLookId;
  /** What the lyrics do to colour and beat hits; absent = untouched. */
  grade?: MoodGrade;
  /** False when lyrics are switched off: nothing is written on the picture. Default true. */
  lyrics?: boolean;
  /** Dust: the two colours of the template. */
  colors?: DustColors;
  /** Riso: the id of the card's ink set (riso-look.ts). */
  inkSet?: string;
  /** Window: what is seen through the word (`windowMode`), the screen colour the card opens on, and the colours it may flip to. */
  windowMode?: WindowMode;
  windowPalette?: string;
  windowAllowed?: readonly string[];
  /** Silhouette (`windowMode: 'silhouette'`): the figure the picture is seen through. */
  windowShape?: string;
  /** A video treatment over the Director's finished reel (`treatment-deal.ts`). */
  treatment?: TreatmentId;
  treatmentVariant?: string;
  /** Screenshot: the time the card was made ("HH:MM", the person's own clock), so the cloud draws the same phone. */
  clock?: string;
  /**
   * An edit preset (`edit-presets.ts`) over Directed or a treatment: its cut rhythm, camera, colour and texture, in one of its takes. Over a
   * live look or Riso, which colour the picture themselves, only its cut.
   */
  preset?: PresetId;
  presetTake?: string;
  /** A camera technique over the preset (`camera-techniques.ts`). */
  technique?: CardTechnique;
  /** The colour the preset is graded in, in place of its own (`genre-grades.ts`). */
  genreGrade?: GenreGradeId;
  /** The pixel filter's block size over a graded picture. */
  pixel?: PixelSize;
  /** A board's retro night effects (`night-fx.ts`): glass over the picture, a low frame rate, blur dissolves, cuts slowing as they end. */
  nightFx?: NightFx;
};

/** The font families a card draws with, so each is fetched (from this site) the first time a card needs it, not before. */
function familiesFor(opts: PackRendererOpts): string[] {
  if (opts.style === 'window' && opts.typeStyle) return [...new Set([opts.font, ...typeFamilies(opts.typeStyle, opts)])];
  if (opts.style === 'dust' || opts.style === 'riso' || opts.style === 'window') return [opts.font];
  if (opts.style === 'pulise') return [opts.font, opts.fontSecondary];
  const recording = ((opts.preset === 'vhs' && opts.presetTake === 'rec') || (opts.preset === 'mono' && opts.presetTake === 'cctv') || gradeShowsPlay(opts.genreGrade)) && !cutOnly(opts) ? [REC_FONT] : [];
  if (opts.style === 'treatment') {
    const typed = opts.treatment === 'typewriter' ? [TYPEWRITER_FONT] : opts.treatment === 'screenshot' ? [SCREENSHOT_FONT] : [];
    return [...(opts.typeStyle ? typeFamilies(opts.typeStyle, opts) : [opts.font, opts.fontSecondary]), ...recording, ...typed];
  }
  return [...(opts.typeStyle ? typeFamilies(opts.typeStyle, opts) : []), ...recording];
}

export type PackRenderer = {
  canvas: HTMLCanvasElement;
  setOpts(opts: PackRendererOpts): void;
  render(frame: number): Promise<void>;
  /** Snapshot current frame to a 2D-friendly canvas (safe blit source). `resolution` < 1 reads back fewer pixels. */
  extractCanvas(resolution?: number): CanvasImageSource;
  /** The browser took the GPU surface away (a long idle, a sleeping laptop, a GPU reset). The renderer cannot draw any more. */
  lost(): boolean;
  destroy(): void;
};

let shared: PackRenderer | null = null;

/** What a card without music or lyrics holds. One array, so a world that compares by identity does not take it for new input every frame. */
const NOTHING: readonly never[] = [];

/** Reads a picture into a texture, fresh from the network (`fetchFresh`). */
export async function loadTexture(url: string, what: string): Promise<Texture> {
  const response = await fetchFresh(url);
  if (!response?.ok) throw new Error(`${what} couldn’t be loaded${response ? ` (${response.status})` : ''}. Reload the page or go back to our photos.`);
  const bitmap = await createImageBitmap(await bodyWithin(response, PICTURE_BODY_MS)).catch(() => null);
  if (!bitmap) throw new Error(`${what} could not be read as a picture.`);
  return Texture.from(bitmap);
}

/**
 * Where a Window card's picture comes from: the Director's reel, an approved photo, or a photo or clip (ours or the person's). Exactly one.
 * Its screen is black or white (a Silhouette's red, black or white, around a known figure) and holds that colour. Anything else is a mistake in the card, and is not drawn around.
 */
function checkWindow(opts: PackRendererOpts): WindowMode {
  const { windowMode: mode, windowPalette: palette, windowAllowed: allowed, windowShape: shape } = opts;
  if ((mode !== 'plain' && mode !== 'silhouette') || !palette || !allowed) throw new Error('Window needs its picture as it is, a screen colour and the colours it may flip to.');
  const screens: readonly string[] = mode === 'silhouette' ? (shape && isDrawnFigure(shape) ? DRAWN_SCREENS : SILHOUETTE_SCREENS) : WINDOW_PALETTE_IDS.filter(id => id !== 'red' && id !== 'pink');
  if (![palette, ...allowed].every(id => screens.includes(id))) throw new Error('Window has no such screen colour.');
  if (mode === 'silhouette' ? !shape || !SILHOUETTE_IDS.includes(shape) : shape !== undefined) throw new Error(mode === 'silhouette' ? 'Silhouette has no such figure.' : 'Only a Silhouette has a figure.');
  if (opts.effectId) throw new Error('Window shows only a picture behind the word.');
  const sources = [Boolean(opts.reel?.length), Boolean(opts.plateId), Boolean(opts.photoUrl || opts.motionUrl)].filter(Boolean).length;
  if (sources !== 1) throw new Error('A Window card needs exactly one picture.');
  return mode;
}

export async function createPackRenderer(
  canvas: HTMLCanvasElement,
  opts: PackRendererOpts,
  /** Edge smoothing on the whole surface. The cloud turns it off for Dust: its grains are already soft, and it costs 6× the time there. */
  antialias = true,
  /** Pixels drawn per pixel of the 1080×1920 frame. */
  scale = 1,
): Promise<PackRenderer> {
  const app = new Application();
  let initialized = false;
  let scene: ReturnType<typeof createPackScene> | null = null;
  let current = opts;
  let photoTexture: Texture | null = null;
  let photoUrlLoaded = '';
  let stillTexture: Texture | null = null;
  let stillUrlLoaded = '';
  let cutoutTexture: Texture | null = null;
  let cutoutUrlLoaded = '';
  let motion: Motion | null = null;
  let reel: Reel | null = null;
  let motionUrlLoaded = '';
  let cuts: Cut[] = [];
  let cutsKey = '';
  let dustPoints: DustPoints | null = null;
  let risoPhoto: RisoPhoto | null = null;
  let risoKey = '';
  const figures = new Map<string, Texture>();
  let presetPass: PresetPass | null = null;
  /** Bento's other tiles: each the reel's own edit on the same cuts, and its own pass of the preset. */
  let tileReels: Reel[] = [];
  let tilesKey = '';
  const tilePasses: PresetPass[] = [];
  const dropTiles = () => {
    for (const tile of tileReels) tile.destroy();
    tileReels = [];
    tilesKey = '';
  };
  let contextLost = false;
  let gl: WebGL2RenderingContext | WebGLRenderingContext | null = null;

  const dispose = () => {
    scene?.destroy();
    scene = null;
    presetPass?.destroy();
    presetPass = null;
    dropTiles();
    for (const pass of tilePasses.splice(0)) pass.destroy();
    photoTexture = null;
    photoUrlLoaded = '';
    stillTexture = null;
    stillUrlLoaded = '';
    cutoutTexture = null;
    cutoutUrlLoaded = '';
    motion?.destroy();
    motion = null;
    reel = null;
    motionUrlLoaded = '';
    clearReelPictures();
    cutsKey = '';
    dustPoints = null;
    risoPhoto = null;
    risoKey = '';
    for (const texture of figures.values()) texture.destroy(true);
    figures.clear();
    if (initialized) {
      try { app.destroy(false, { children: true }); } catch { /* a lost surface cannot be torn down cleanly */ }
    }
    // Give the GPU surface back now: a replacement for a lost surface must not pile up next to it.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    gl = null;
    initialized = false;
  };

  /**
   * Reads the person's picture (still, cut-out, clip) once per link; one that cannot be read is an error, never a stand-in.
   * A picture that is replaced is given back to the GPU at once: the shelf draws one card after another, and Window
   * brings her cut-out in and out with every card.
   */
  async function ensurePicture(photoUrl: string | undefined, cutoutUrl: string | undefined, motionUrl: string | undefined, sources?: readonly ReelSource[]) {
    if (photoUrl !== photoUrlLoaded || (photoUrl && !photoTexture)) {
      photoUrlLoaded = '';
      photoTexture?.destroy(true);
      photoTexture = null;
      if (photoUrl) photoTexture = await loadTexture(photoUrl, 'The photo');
      photoUrlLoaded = photoUrl ?? '';
    }
    if (cutoutUrl !== (cutoutUrlLoaded || undefined) || (cutoutUrl && !cutoutTexture)) {
      cutoutUrlLoaded = '';
      cutoutTexture?.destroy(true);
      cutoutTexture = null;
      if (cutoutUrl) cutoutTexture = await loadTexture(cutoutUrl, 'The photo’s cut-out');
      cutoutUrlLoaded = cutoutUrl ?? '';
    }
    // Pictures stay kept by what they are while their links are renewed: one read later is read from the link of now.
    if (sources?.length) noteLinks(sources);
    const motionKey = sources?.length ? `reel:${sources.map(reelKey).join(',')}` : motionUrl;
    if (motionKey !== (motionUrlLoaded || undefined)) {
      motion?.destroy();
      motion = null;
      reel = null;
      motionUrlLoaded = '';
      if (sources?.length) {
        reel = await loadReel(sources);
        motion = reel;
      } else if (motionUrl) motion = await loadMotion(motionUrl);
      motionUrlLoaded = motionKey ?? '';
    }
  }

  try {
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    await app.init({
      canvas,
      width: WIDTH,
      height: HEIGHT,
      preference: 'webgl',
      autoStart: false,
      sharedTicker: false,
      antialias,
      background: '#000000',
      resolution: scale,
    });
    initialized = true;
    app.ticker.stop();

    // The surface Pixi itself drew on. Asking the canvas for one again can come back empty.
    if (!(app.renderer instanceof WebGLRenderer)) throw new Error(NO_WEBGL);
    const surface = app.renderer.gl;
    gl = surface;
    // Cancelling the event is what allows the browser to give the surface back; we make a fresh renderer instead of waiting for it.
    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); contextLost = true; });

    scene = createPackScene(scale);
    app.stage.addChild(scene.root);
    // At the surface's own resolution: at another, a filter inside it (a live look, a treatment's) is clipped to a corner of the preview.
    const gradeFilter = new ColorMatrixFilter({ resolution: 'inherit' });

    return {
      canvas,
      setOpts(next: PackRendererOpts) {
        current = next;
      },
      async render(frame: number) {
        if (!scene) throw new Error('Pack renderer was destroyed.');
        if (contextLost || surface.isContextLost()) throw new Error('The WebGL context was lost.');
        const { style } = current;
        await ensureFonts(familiesFor(current));
        // Our photography draws one baked effect, or (replacing it) the person's own picture, never both.
        const reelled = Boolean(current.reel?.length);
        if (reelled && (!(style === 'filter' || style === 'riso' || style === 'treatment' || style === 'window') || current.effectId || current.plateId || current.photoUrl || current.motionUrl || current.cutoutUrl)) throw new Error('A reel is drawn by Our photography, a treatment, Riso or Window, alone, not with another picture.');
        if (style === 'filter' && current.effectId && (current.photoUrl || current.motionUrl)) throw new Error('Our photography draws an effect or the person’s own picture, not both.');
        const ownBackdrop = (style === 'filter' && !current.effectId) || style === 'treatment';
        if (style === 'filter' && current.plateId && (current.effectId || current.photoUrl || current.motionUrl)) throw new Error('Our photography draws one picture: our photo, an effect, or the person’s own.');
        if (current.look && (!isLiveLook(current.look) || style !== 'filter' || current.effectId)) throw new Error('A live look is drawn only on a picture of Our photography, not on a baked effect.');
        if (style === 'treatment') {
          if (!current.treatment || !isTreatmentId(current.treatment) || !current.treatmentVariant || !isTreatmentVariant(current.treatment, current.treatmentVariant)) {
            throw new Error('A treatment needs a known finish and variant.');
          }
          if (current.look || current.effectId) throw new Error('A treatment finishes the Directed reel alone, not with a live look or baked effect.');
        } else if (current.treatment || current.treatmentVariant) {
          throw new Error('Only a treatment card carries a treatment.');
        }
        const preset = current.preset ?? null;
        const presetTake = current.presetTake ?? '';
        if (preset || current.presetTake) {
          if (!preset || !isPresetId(preset) || !isPresetTake(preset, presetTake)) throw new Error('An edit preset needs a known preset and take.');
          if (!(style === 'treatment' || style === 'riso' || (style === 'filter' && !current.effectId && !current.plateId))) throw new Error('An edit preset goes over Directed, a treatment, a live look or Riso.');
        }
        if (current.technique && (!preset || !isCardTechnique(current.technique))) throw new Error('A camera technique needs a known technique over an edit preset.');
        if (current.reelOpener !== undefined && !(Number.isInteger(current.reelOpener) && current.reel?.[current.reelOpener]?.kind === 'clip')) throw new Error('A Wild Card opens on one clip of its reel.');
        if (current.plainLook && !preset) throw new Error('A plain look goes over an edit preset.');
        if (current.oneTake && !(current.reel?.length === 1 && current.reel[0].kind === 'clip' && !current.reelPins?.length && current.reelOpener === undefined)) throw new Error('One take plays one clip, alone.');
        if (current.noLoop && !(current.noLoop === true && (current.reel?.length ?? 0) >= 2 && !current.oneTake)) throw new Error('Playing each clip once needs a reel of two or more.');
        if (current.colourOnly && !(current.colourOnly === true && current.genreGrade && !current.technique && current.pixel === undefined)) throw new Error('A colour-only card is a genre grade alone.');
        if (current.pixel !== undefined && !(current.genreGrade && isPixelSize(current.pixel))) throw new Error('The pixel filter goes over a graded picture.');
        if (current.nightFx !== undefined && !(current.preset && !current.colourOnly && isNightFx(current.nightFx))) throw new Error('The night effects go over an edit preset.');
        if (current.genreGrade && (!preset || !isGenreGradeId(current.genreGrade) || cutOnly(current))) throw new Error('A genre grade colours an edit preset’s picture.');
        const presetLook = cutOnly(current) ? null : preset;
        const presetCut = presetCutOf(current);
        const windowMode = style === 'window' ? checkWindow(current) : null;
        const windowOwn = Boolean(windowMode);
        if (style === 'riso' && !current.inkSet) throw new Error('Riso needs an ink set.');
        if (style === 'pulise' && current.inkSet && !PULISE_SET_IDS.includes(current.inkSet)) throw new Error('Pulse has no such colour set.');
        // Riso on a clip is whole-frame: no cut-out.
        const risoMotion = style === 'riso' && Boolean(current.motionUrl || reelled);
        if (style === 'dust' && (current.plateId || current.effectId || current.photoUrl || current.cutoutUrl || current.motionUrl || current.reel)) throw new Error('Dust is drawn from the lyrics alone.');
        const cutOut = style === 'riso' && !risoMotion;
        const ownPicture = cutOut || ownBackdrop || windowOwn || risoMotion;
        // Our photography can also draw our approved photo itself (with a live look on it). Treatments never use a plate.
        const photoUrl = (cutOut || windowOwn || style === 'filter') && current.plateId ? plateUrl(current.plateId) : current.photoUrl;
        const cutoutUrl = cutOut ? (current.plateId ? plateCutoutUrl(current.plateId) : current.cutoutUrl) : undefined;
        if (ownPicture) await ensurePicture(photoUrl, cutoutUrl, current.motionUrl, current.reel);
        else await ensurePicture(undefined, undefined, undefined);
        // The six figures are small and shared by every Silhouette card: each is read once and kept.
        const shape = windowMode === 'silhouette' ? current.windowShape : undefined;
        if (shape && !figures.has(shape)) figures.set(shape, await loadTexture(silhouetteUrl(shape), 'The silhouette'));
        const windowFigure = shape ? figures.get(shape) : undefined;

        // A baked photography effect. One that cannot be loaded shows the downtime message.
        const stillUrl = style === 'filter' && current.effectId ? photoEffectUrl(current.effectId) : null;
        let still: Texture | null = null;
        if (stillUrl) {
          if (stillUrl !== stillUrlLoaded || !stillTexture) {
            // The still of the card before is given back: Window deals a different one to every card, and each is a full-frame picture.
            if (stillTexture) await Assets.unload(stillUrlLoaded);
            stillUrlLoaded = stillUrl;
            try {
              stillTexture = await Assets.load(stillUrl) as Texture;
            } catch {
              stillTexture = null;
            }
          }
          still = stillTexture;
        }

        const reaction = packReaction(current.music, frame);
        const { ms, energy, beatIndex, beatGapMs } = reaction;
        // A video or GIF shows the clip's frame for this moment. Stutter rocks back over the frames before the beat: found
        // exactly here, while live the treatment replays them from the ones it just drew.
        const seekMs = style === 'treatment' && current.treatment === 'stutter' && !motionLive()
          ? stutterSourceMs(ms, current.music?.beatsMs ?? NOTHING, current.music?.downbeatsMs ?? NOTHING, current.treatmentVariant)
          : ms;
        if (!reel && tileReels.length) dropTiles();
        if (motion) {
          if (reel) {
            // The Director's edit of several pictures, to this music; `seek` takes the moment of the song.
            reel.direct(current.music, current.cutSeed ?? 0, durationOf(current), presetCut, current.reelPins, current.reelOpener, current.oneTake, current.noLoop);
            await motion.seek(seekMs);
            const count = style === 'treatment' && current.treatment === 'bento' ? bentoTiles(current.treatmentVariant) : 0;
            const key = count > 1 ? `${motionUrlLoaded}|${count}` : '';
            if (key !== tilesKey) {
              dropTiles();
              if (key) tileReels = await Promise.all(Array.from({ length: count - 1 }, (_, index) => loadReel(current.reel!, { lane: index + 1, of: count })));
              tilesKey = key;
            }
            await Promise.all(tileReels.map((tile) => {
              tile.direct(current.music, current.cutSeed ?? 0, durationOf(current), presetCut, current.reelPins, current.reelOpener, current.oneTake, current.noLoop);
              return tile.seek(seekMs);
            }));
          } else if (current.look) {
            // A card with a live look plays its video straight through, as one piece (looping if it is shorter than the clip), not cut up.
            cuts = [];
            cutsKey = '';
            await motion.seek(ms % Math.max(1, motion.durationMs));
          } else {
            // The edit: pieces of the clip, cut on the beat, differently for each card.
            const key = `${motionUrlLoaded}|${current.cutSeed ?? 0}|${JSON.stringify(current.motionShots ?? null)}|${current.music?.beatsMs.length ?? 0}|${current.music?.energy.length ?? 0}|${current.music?.accentsMs?.join(',') ?? ''}|${current.music?.pace ?? ''}|${current.music?.drive ?? ''}|${preset ?? ''}|${presetCut?.rhythm.ramp ? 'ramp' : ''}`;
            if (key !== cutsKey) {
              cuts = planCuts(current.motionShots ?? [[0, motion.durationMs]], current.music?.beatsMs ?? [], current.cutSeed ?? 0, durationOf(current), current.music, presetCut?.rhythm);
              cutsKey = key;
            }
            await motion.seek(cuts.length ? sourceMsAt(cuts, seekMs) : seekMs, cuts.length ? sourceRateAt(cuts, seekMs) : 1);
          }
        }

        // Dust: its air is made once, then every frame is a function of the clock.
        if (style === 'dust') dustPoints ??= airDust();
        // Riso photo: read into one light-and-silhouette map once. Riso clip: refresh a whole-frame lightness map each frame.
        if (style === 'riso') {
          if (risoMotion) {
            const frame = motion?.texture.source.resource as (CanvasImageSource & { width: number; height: number }) | undefined;
            if (!frame) throw new Error('Riso needs a video or GIF.');
            const key = `${motionUrlLoaded}|motion`;
            if (risoKey !== key || !risoPhoto) {
              risoPhoto = prepareRisoFrame(frame);
              risoKey = key;
            } else {
              prepareRisoFrame(frame, risoPhoto);
            }
          } else {
            const picture = photoTexture?.source.resource as (CanvasImageSource & { width: number; height: number }) | undefined;
            const mask = cutoutTexture?.source.resource as (CanvasImageSource & { width: number; height: number }) | undefined;
            if (!picture || !mask) throw new Error('Riso needs a photo and its cut-out.');
            const key = `${photoUrl}|${cutoutUrl}`;
            if (risoKey !== key || !risoPhoto) {
              risoPhoto = prepareRisoPhoto(picture, mask);
              risoKey = key;
            }
          }
        }
        if (ownBackdrop && !photoTexture && !motion) throw new Error(style === 'treatment' ? 'A treatment needs a Directed picture.' : 'Our photography needs an effect or a picture.');
        // Window: the picture behind the word is the reel's or clip's frame, or the photo.
        let windowPicture: Texture | undefined;
        if (windowMode) {
          windowPicture = motion?.texture ?? photoTexture ?? undefined;
          if (!windowPicture) throw new Error('Picture for this Window couldn’t load. Reload the page.');
        }

        // The preset's pass: the picture through its camera, colour and texture, timed to the edit's cuts and the drums.
        let picture = ownBackdrop ? (motion?.texture ?? photoTexture) : still;
        let tiles: Texture[] = tileReels.map(tile => tile.texture);
        if (presetLook && picture) {
          presetPass ??= createPresetPass(scale);
          const cutsMs = reel ? reel.cutsMs() : motion && !current.look ? cuts.slice(1).map(cut => cut.atMs) : [];
          const seed = current.cutSeed ?? 0;
          const at = { ms, cutsMs, durationMs: durationOf(current), music: current.music, energy, seed };
          const framed = presetFrame(presetLook, presetTake, at);
          const graded = current.colourOnly && current.genreGrade ? colourOnlyFrame(framed, current.genreGrade)
            : { ...framed, look: { ...withGenreGrade(framed.look, current.genreGrade), ...(current.pixel ? { pixel: current.pixel } : {}), ...(cutOnly(current) ? {} : glassLook(current.nightFx?.glass)) }, ...(!framed.rec && gradeShowsPlay(current.genreGrade) ? { rec: playDisplay(ms, seed) } : {}) };
          const techniqued = withTechnique(graded, current.technique, at);
          const moment = gradeLeaks(current.genreGrade) ? techniqued : { ...techniqued, leak: 0 };
          const fitted = style === 'treatment' ? fitTreatment(moment, current.treatment) : moment;
          picture = presetPass.draw(picture, fitted, ms, seed, app.renderer);
          // The camcorder's REC display is on the first tile only.
          tiles = tiles.map((tile, index) => (tilePasses[index] ??= createPresetPass(scale * TILE_SCALE)).draw(tile, { ...fitted, rec: null }, ms, seed + index + 1, app.renderer));
        }
        const beat = calmBeat(reaction.beat, current.grade);
        // A preset is the card's colour: the lyrics' grade only calms its beat.
        if (current.grade && !presetLook) {
          gradeFilter.matrix = gradeMatrix(current.grade) as ColorMatrixFilter['matrix'];
          scene.root.filters = [gradeFilter];
        } else scene.root.filters = [];
        const copy = activePackCopy(current.cues, frame);
        const wordEnter = packWordEnter(ms, copy.wordStartMs, Boolean(copy.word));
        scene.update({
          style,
          beat,
          energy,
          beatIndex,
          beatGapMs,
          frame,
          layout: current.layout,
          font: current.font,
          fontSecondary: current.fontSecondary,
          phrase: copy.phrase,
          word: copy.word,
          wordEnter,
          ms,
          durationMs: durationOf(current),
          words: copy.words,
          background: picture,
          preset: presetLook ?? undefined,
          colors: current.colors,
          typeStyle: current.typeStyle,
          typeFinish: current.typeFinish,
          typeAccent: current.typeAccent,
          typeEmphasis: current.typeEmphasis,
          look: current.look,
          lyrics: current.lyrics !== false,
          dustPoints: style === 'dust' ? dustPoints : null,
          beatsMs: current.music?.beatsMs ?? NOTHING,
          downbeatsMs: current.music?.downbeatsMs ?? NOTHING,
          dustWord: current.lyrics !== false ? dustWordAt(current.cues, ms) : null,
          cues: current.lyrics !== false ? current.cues : NOTHING,
          seed: current.layout.seed,
          inks: style === 'riso' && current.inkSet ? risoInkSetById(current.inkSet).inks : undefined,
          pulseSet: style === 'pulise' ? current.inkSet : undefined,
          live: motionLive(),
          risoPhoto: style === 'riso' ? risoPhoto : null,
          windowPicture,
          windowPalette: current.windowPalette,
          windowAllowed: current.windowAllowed,
          windowShape: windowFigure ? current.windowShape : undefined,
          windowFigure,
          treatment: style === 'treatment' ? current.treatment : undefined,
          treatmentVariant: style === 'treatment' ? current.treatmentVariant : undefined,
          tiles,
          clock: style === 'treatment' ? current.clock : undefined,
        }, app.renderer);
        app.render();
      },
      extractCanvas(resolution = 1) {
        return app.renderer.extract.canvas({ target: app.stage, frame: new Rectangle(0, 0, WIDTH, HEIGHT), resolution }) as unknown as CanvasImageSource;
      },
      lost: () => contextLost || surface.isContextLost(),
      destroy: dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** One shared WebGL surface for the whole pack UI. If the browser took it away, a new one is made. */
async function sharedRenderer(opts: PackRendererOpts): Promise<PackRenderer> {
  if (shared?.lost()) destroySharedPackRenderer();
  if (shared) {
    shared.setOpts(opts);
    return shared;
  }
  const offscreen = document.createElement('canvas');
  shared = await createPackRenderer(offscreen, opts, true, PREVIEW_DRAW_SCALE);
  return shared;
}

/** A live look or Riso colours the picture itself: a preset over it brings only its cut. */
/** A live look, Riso and a Wild Card take only a preset's cuts: no camera, flashes, technique or colour of its own. */
/** A colour-only card's moment: the grade's colour on the picture as filmed, with none of the preset's camera, flashes or texture. */
function colourOnlyFrame(frame: PresetFrame, grade: GenreGradeId): PresetFrame {
  return { ...frame, look: gradeColourOnly(grade), zoom: 1, shiftX: 0, shiftY: 0, rotate: 0, whipBlur: 0, zoomBlur: 0, flash: 0, leak: 0, tear: 0, pulse: 0, trails: 0,
    glitch: 0, glitchK: 0, glitchDense: 0, rec: null };
}

const cutOnly = (opts: PackRendererOpts) => Boolean(opts.look) || opts.style === 'riso' || Boolean(opts.plainLook);

/** How a card's edit preset cuts the reel: its rhythm, and how long its dissolves take. */
const durationOf = (opts: PackRendererOpts) => opts.durationMs ?? FULL_CLIP_MS;

function presetCutOf(opts: PackRendererOpts) {
  const preset = opts.preset ?? null;
  if (!preset) return undefined;
  const take = opts.presetTake ?? '';
  // A step-printed take's frame rate is part of its look, so a look or Riso that brings only the cut plays smoothly.
  const fx = opts.nightFx;
  const stepMs = cutOnly(opts) ? 0 : fx?.fps ? Math.round(1000 / fx.fps) : presetStepMs(preset, take);
  const rhythm = presetRhythm(preset, take);
  const timed = opts.technique?.id === 'velocity' ? { ...rhythm, ramp: true } : fx?.slowRamp ? { ...rhythm, ramp: false, slow: true } : rhythm;
  const dissolveMs = fx?.blurDissolve ? BLUR_DISSOLVE_MS : TRANSITION[preset](take) === 'dissolve' ? DISSOLVE_MS : 0;
  return { rhythm: timed, dissolveMs, stepMs, ...(fx?.blurDissolve ? { dissolveBlur: true } : {}) };
}

/** Before a shelf of still cards is drawn, each at its `frame`: the pictures they show are fetched side by side (see `warmStills`). */
export async function warmPackStills(cards: readonly { opts: PackRendererOpts; frame: number }[]): Promise<void> {
  await warmStills(cards.flatMap(({ opts, frame }) => (opts.reel?.length
    ? [{ sources: opts.reel, ms: packReaction(opts.music, frame).ms, music: opts.music, seed: opts.cutSeed ?? 0, durationMs: durationOf(opts), preset: presetCutOf(opts), pins: opts.reelPins, opener: opts.reelOpener, oneTake: opts.oneTake, noLoop: opts.noLoop }]
    : [])));
}

/** Before a card plays: the pictures its edit opens on are read first (see `readyToPlay`). */
export function readyPackToPlay(opts: PackRendererOpts, stillWanted: () => boolean): Promise<void> {
  return readyToPlay(opts.reel ?? [], { music: opts.music, seed: opts.cutSeed ?? 0, durationMs: durationOf(opts), preset: presetCutOf(opts), pins: opts.reelPins, opener: opts.reelOpener, oneTake: opts.oneTake, noLoop: opts.noLoop }, stillWanted);
}

export function destroySharedPackRenderer() {
  shared?.destroy();
  shared = null;
}

/**
 * Drawing goes one frame at a time through this queue. The renderer reads its options while it works, so two
 * cards drawn at once (a poster while another card plays) would each be drawn with the other's look.
 */
let queue: Promise<unknown> = Promise.resolve();
/** A frame still drawing after this long (a download the browser left hanging) no longer holds up the frames behind it. */
export const DRAW_HOLD_MS = 45_000;

/** Render with shared WebGL, blit into a 2D target canvas (cards / export). */
export function blitPackFrame(target: HTMLCanvasElement, opts: PackRendererOpts, frame: number): Promise<void> {
  const previous = queue;
  const drawn = previous.then(() => draw(target, opts, frame));
  queue = previous.then(() => new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, DRAW_HOLD_MS);
    void drawn.catch(() => undefined).finally(() => { clearTimeout(timer); resolve(); });
  }));
  return drawn;
}

async function draw(target: HTMLCanvasElement, opts: PackRendererOpts, frame: number) {
  let renderer = await sharedRenderer(opts);
  try {
    await renderer.render(frame);
  } catch (cause) {
    // The surface was lost while drawing: start again on a fresh one, once.
    if (!renderer.lost()) throw cause;
    renderer = await sharedRenderer(opts);
    await renderer.render(frame);
  }
  const ctx = target.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D blit is unavailable.');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.imageSmoothingQuality = 'high';
  // The frame is copied straight from the GPU surface, in the same task that drew it (later it would be blank).
  // Reading it back at a lower resolution instead put the picture of a filtered card into one corner on some GPUs.
  ctx.drawImage(renderer.canvas, 0, 0, target.width, target.height);
}
