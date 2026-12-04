"""Prepares a person's uploads for MUMOO Staging, on CPU, in our own cloud (nothing goes to a third party).

  photo   a JPEG  ->  a cut-out mask of the subject (PNG), made by a self-hosted U2-Net model (run straight
          on onnxruntime: the rembg package alone took over a minute to import on a cold container)
  motion  a video or GIF  ->  an H.264 copy (the whole video, muted, at most 1080x1920), a poster still and
          the list of its shots, so a creative can cut and arrange them on the beat; and (when asked) a small copy of
          that clip for the shelf to stream (`small`)
  small   a prepared clip  ->  its small copy alone (for clips prepared before small copies were made)
  describe  a library photo or prepared clip  ->  what it is seen to show (`LOOKS`, each 0..1), tags to suggest
          (`SEEN_WORDS`), how much it looks like each mood board and its likeness (an embedding the admin's own
          filing is compared by), by a self-hosted SigLIP 2 model (Apache 2.0); and the reader's sentence, subject and
          camera angle, by a self-hosted Qwen2.5-VL model (Apache 2.0) on a GPU. Nothing is generated but those words.

  submit  POST  JSON {kind, source, puts}  ->  {"id": "fc-..."}   (instant)
  status  GET   ?id=fc-...                 ->  202 running | 200 JSON result | 4xx/5xx

Only our own server calls this (bridge secret). It hands over links that already expire: one to read the
upload and one per output to write. The worker never holds storage credentials.
"""
from __future__ import annotations

import functools
import io
import json
import re
import subprocess
import tempfile
import traceback
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException, Request, Response
import modal

APP = "mumoo-prepare-media-staging"
CALL_RE = re.compile(r"^fc-[A-Za-z0-9]{8,48}$")
STORAGE_HOST = re.compile(r"^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$")
SOURCE_LIMIT = 150_000_000
MAX_SECONDS = 60
CLIP_MAX_BYTES = 38_000_000
SCENE_THRESHOLD = 0.32
MIN_SHOT_MS = 800
MAX_SHOTS = 40
# A clip's opening is dark until a frame is half as bright as the clip gets (and above near-black, 24 of 255; video black is 16).
DARK_SCAN_SECONDS = 3
DARK_Y = 24
LIT_SHARE = 0.5
MOST_DARK_MS = 2000
# Dust reads the mask at 180x320, and U2-Net itself looks at 320x320, so a larger mask only costs time.
MASK_SIDE = 640
MODEL_PATH = "/models/u2net.onnx"
MODEL_URL = "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx"
MODEL_MD5 = "60024c5c889badc19c04ad937298a77b"
OUTPUTS = {"photo": {"cutout"}, "motion": {"motion", "poster"}, "small": {"small"}, "describe": set(), "measure": set()}
# Outputs a kind may also be asked for.
OPTIONAL = {"motion": {"small"}}
# The shelf's copy of a clip: a card is a few hundred pixels wide, and a light file reaches the page and is decoded in a moment.
SMALL_WIDTH = 540

SEER = "google/siglip2-base-patch16-224"
# What the brain can ask a picture to show: the song themes (SONG_THEMES in creative/src/song-themes.ts) and the genre looks
# (THEME_TAGS in creative/src/genre-guide.ts); a test keeps the keys the same. A look is the best of its phrasings.
LOOKS = {
    "party": ["people partying", "a party", "a festival crowd"],
    "dancing": ["people dancing", "a dancer", "breakdancing"],
    "nightlife": ["a night out", "neon lights at night", "a nightclub"],
    "seduction": ["a sexy woman", "a beautiful woman", "legs in high heels"],
    "romance": ["a romantic couple", "a couple kissing"],
    "heartbreak": ["a lonely, sad person", "tears"],
    "money": ["money", "cash", "a luxury lifestyle", "champagne", "jewelry", "a designer bag"],
    "cars": ["a car", "a sports car", "driving a car"],
    "street": ["an urban street", "graffiti"],
    "city": ["a city", "a city skyline at night"],
    "summer": ["a beach", "summer", "a swimming pool"],
    "nature": ["nature", "a forest", "a landscape"],
    "freedom": ["an open road", "travel"],
    "faith": ["a church", "people praying"],
    "friends": ["a group of friends", "friends laughing together"],
    "fame": ["a performer on stage", "a concert", "a DJ"],
    "club": ["a nightclub", "a club with lights"],
    "abstract": ["abstract shapes"],
    "geometric": ["geometric shapes"],
    "architecture": ["architecture"],
    "neon": ["neon lights"],
    "retro": ["a retro, vintage look"],
    "beach": ["a beach"],
    "tropical": ["palm trees"],
    "sunset": ["a sunset"],
    "space": ["outer space"],
    "underwater": ["underwater"],
    "rain": ["rain"],
    "smoke": ["smoke"],
    "fire": ["fire"],
    "mountains": ["mountains"],
    "road": ["a road"],
    "crowd": ["a crowd of people"],
    "fashion": ["fashion", "high heels", "a designer outfit"],
    "luxury": ["luxury", "a luxury lifestyle"],
    "robots": ["a robot"],
    "dark": ["a dark, moody scene"],
    "glitch": ["a glitch effect"],
    "surreal": ["a surreal scene"],
    "futuristic": ["a futuristic scene"],
    "fantasy": ["a fantasy world"],
    "cozy": ["a cozy room"],
    "collage": ["a collage"],
    "instruments": ["musical instruments"],
    "studio": ["a music studio"],
    "stage": ["a stage"],
    "industrial": ["an industrial setting"],
}
# Tags the admin may be offered, as they would type them (each a tag the server accepts).
SEEN_WORDS = [
    "car", "sports car", "motorbike", "driving", "road", "girl", "girls", "guy", "guys", "woman", "man", "couple",
    "crowd", "dancer", "dancing", "dj", "singer", "friends", "club", "bar", "festival", "concert", "stage", "studio",
    "street", "city", "skyline", "rooftop", "beach", "pool", "sea", "desert", "yacht", "jet", "champagne", "drinks",
    "money", "jewelry", "watch", "sunglasses", "designer bag", "heels", "dress", "suit", "fashion", "luxury", "neon",
    "lights", "laser", "smoke", "fire", "fireworks", "confetti", "sunset", "night", "rain", "snow", "palm trees",
    "flowers", "close up", "face", "hands", "legs", "silhouette", "black and white", "selfie", "walking", "kiss",
    "microphone", "turntables", "guitar", "piano", "phone", "graffiti", "skating", "surfing", "gym", "hotel",
]
# The mood boards (BOARDS in creative/src/boards.ts; a test keeps the ids the same). Each is a crate for one sound, described by what the
# admin really files on it (read from the library on 29 Nov 2026), not by a theme: `scene` is what the reader is told, `phrases` what
# SigLIP is asked (a board scores the best of them).
BOARD_SCENES = {
    "rave-warehouse": ("the club and the stage: a DJ at the decks, a concert or festival crowd, laser beams, stage lights, pyrotechnics and "
                       "fireworks over a stage, smoke, a dark warehouse rave, silhouettes dancing in red or blue light",
                       ["a DJ performing in a club", "a festival crowd with laser lights", "a concert stage with smoke and lights",
                        "a crowd in a dark warehouse rave", "silhouettes dancing in red light", "pyrotechnics over a concert crowd"]),
    "sunset-coast": ("the coast and the water: beaches, the coastline from above, the sea at sunset or under the moon, piers and docks, palm "
                     "trees, a jet ski, a horse on the beach, a couple watching the sunset, an infinity pool at dusk",
                     ["a beach at sunset", "an aerial view of a coastline", "the sea at sunset", "palm trees on a beach",
                      "a pier at sunset", "a couple watching the sunset by the sea"]),
    "street-concrete": ("the city and the ride: riders on the open road (a highway, a coast or mountain road at sunset, fog, a city "
                        "street in traffic), a sportbike in full gear, motorbikes rolling together, city streets at dusk or night, skylines, "
                        "a subway or train station, a basketball hoop against concrete, police lights",
                        ["a motorcyclist riding on a highway", "a rider on a coastal road at sunset", "a sportbike rider in full gear",
                         "a city street at dusk with traffic", "a subway train in a station", "a basketball hoop against a concrete wall"]),
    "block-party": ("the party and the flex mixed, as people edit it today: a DJ at an outdoor party, a crowd outside, street and break "
                    "dance, sports cars, a car drifting with smoke, glamorous outfits, swag; motorbikes as a show, not a ride: a wheelie, "
                    "a stunt, a jump on a dirt track, a rider posing in a helmet under neon, a bike in a dark garage or a red-lit warehouse",
                    ["a DJ at an outdoor block party", "people dancing in the street", "a sports car drifting with smoke",
                     "a motorbike doing a wheelie stunt", "a rider posing in a helmet under neon light", "a breakdancer on the street"]),
    "luxury-flex": ("wealth on show, in any light and anywhere (a coast road at sunset is still the flex): supercars and their "
                    "interiors, a Mercedes G-Class or a Ferrari, a garage or showroom of cars, a mansion, a yacht, watches, money, "
                    "glamorous people",
                    ["a luxury sports car", "the interior of a luxury car", "a row of supercars outside a mansion", "a yacht at sea",
                     "luxury watches", "stacks of money"]),
    "night-neon": ("retro neon and lo-fi: a neon grid under a setting sun, retro-futuristic cities and corridors, an arcade, cassette tapes, "
                   "a boombox, a vinyl record player, VHS grain, the city at dusk reflected in water, rain on a windscreen at night",
                   ["a neon grid with a retro sunset", "a neon arcade", "a cassette tape close up", "a vinyl record spinning",
                    "a retro-futuristic neon city", "rain on a car windscreen at night"]),
    "intimate-velvet": ("intimate and dim, indoors: a couple close in soft light, candles in a dark room, a dancer's silhouette and shadows, "
                        "a ballet dancer, a cosy room in purple light",
                        ["a couple embracing in a dimly lit room", "candles in a dark room", "a dancer's silhouette in shadow",
                         "a ballet dancer in soft light"]),
    "live-raw": ("live rock on stage: a rock band, an electric guitar, a drummer, a mosh pit, stage fire",
                 ["a rock band playing live", "an electric guitar on stage", "a mosh pit", "a drummer on stage"]),
    "pop-studio": ("bright pop and glamour: a glamorous outfit, dancers against colourful backdrops, a microphone in bokeh light, fireworks "
                   "over a city, confetti, a fashion shoot",
                   ["dancers against a colourful backdrop", "a woman in a glamorous outfit", "a microphone with bokeh lights",
                    "fireworks over a city at night", "confetti and glitter"]),
    "horizon-soul": ("nature, wide and still: forests, mist, mountains and snow, rivers and canyons, autumn leaves, coral reefs from above, a "
                     "campfire, adventure in the wild (snowboarding, a bungee jump), a choir, a piano",
                     ["a misty forest", "snowy mountains", "a river through a valley", "autumn leaves in a forest",
                      "a coral reef from above", "a person snowboarding", "a church choir", "hands playing a piano"]),
    "sad-melancholy": ("sad, grey and still: raindrops on a window, an overcast sky, an empty street at night, a silhouette in fog, a dim "
                       "bedroom, a lone figure walking, hands or a face close up in low light, grey ocean waves, a deserted subway platform",
                       ["raindrops on a window", "an overcast grey sky", "an empty street at night", "a silhouette in fog",
                        "a lone person walking", "a face in low light", "grey ocean waves", "an empty subway platform"]),
    # Kept apart from the songs' creatives (`apart` in boards.ts): chosen by what happens in it, wherever it is and in any light.
    "funny-memes": ("everyday people caught on camera, anywhere and in any light: a trick, stunt or fail on a scooter, a skateboard, a "
                    "bike or a pogo stick, in a skatepark, a street, a park or on a roof, a crash, a jump, people struggling with a job "
                    "or a machine, an odd or absurd moment, a funny face or reaction, a prank, an animal doing something silly",
                    ["a person doing a stunt on a scooter", "a funny fail or crash", "people struggling to carry something",
                     "a person making a funny face", "an animal doing something silly"]),
    # Filed by the admin alone until what they are for is decided: nothing to look for, so the reader never suggests them.
    "wild-card": ("", []),
    "reserve": ("", []),
}
# SigLIP's own odds are small and spread: a clear look scores about 0.2 to 0.7, a faint one 0.01. Strength is read on a log scale between these.
FAINT = 0.003
CLEAR = 0.3
SEEN_AT = 0.02
MOST_SEEN = 8
FRAMES = 6

# What a picture mainly shows, so the Director can mix them (SUBJECTS in creative/src/subjects.ts; a test keeps the ids the same). The
# reader names one; SigLIP is asked `phrases` and must see it too, or the admin is shown the disagreement. Nothing here names a board.
SUBJECT_SCENES = {
    "artist_stage": ["a DJ performing", "a singer on stage", "a band playing live", "a musician with an instrument"],
    "crowd_party": ["a crowd of people at a concert", "people partying", "a festival crowd"],
    "dancers": ["a person dancing", "a group of dancers"],
    "people_fashion": ["a portrait of a person", "a fashion model", "a woman posing", "a couple together"],
    "vehicles": ["a car", "a motorcycle", "a boat", "an airplane"],
    "city_street": ["a city street", "a city skyline", "buildings in a city"],
    "nature": ["a landscape", "a forest", "mountains", "the sea", "a beach", "leaves and plants", "the sky"],
    "objects_detail": ["a close-up photo of an object", "a still life", "an object on a surface", "a close-up of a detail"],
    "abstract_neon": ["abstract shapes", "neon lights", "colorful light patterns"],
    "animals": ["an animal", "a dog", "a horse", "a bird"],
    "action_sports": ["a person doing a sport", "a skateboarder", "a surfer", "a person doing a stunt"],
    "other": [],
}
SUBJECTS = list(SUBJECT_SCENES)
ANGLES = ["aerial", "wide", "medium", "close-up"]
# The reader's subject is doubted only when SigLIP clearly sees another (SUBJECT_CLEAR or more) and barely sees this one (under
# SUBJECT_SEEN, and not among its SUBJECT_TOP strongest): SigLIP misses many things (a stack of cash, a woman in a pool), so seeing
# nothing is no doubt. Of the 356 items an earlier, stricter rule doubted, 89 stay doubted, most of them worth the admin's look.
SUBJECT_SEEN = 0.2
SUBJECT_CLEAR = 0.5
SUBJECT_TOP = 3

READER = "Qwen/Qwen2.5-VL-7B-Instruct"
# Stills of a clip the reader looks at, and the most pixels of each (the processor keeps the shape): enough to tell a city from above
# from a crowd, few enough to stay quick.
READER_STILLS = 4
READER_PIXELS = 672 * 672
READER_SIDE = 1024
# The longest an item waits for the reader (a cold GPU loads the model in about a minute); past it, the item is described without.
READER_WAIT = 300
# No boards and no example things in the question: words in it are what the reader then sees.
READER_ASK = (
    "These are stills from one video (or one photo). Describe only what is plainly visible in them. Do not guess: if you are unsure "
    "what something is, say less, and never name a thing you cannot clearly see.\n\n"
    "The camera, as it is in most of the stills:\n"
    "- aerial: looking down from high above, as from a plane or a drone\n"
    "- wide: a whole scene, people small in it\n"
    "- medium: people from the waist up, or a thing a few metres away\n"
    "- close-up: a face, hands or one thing filling the picture\n\n"
    "The one subject it mainly shows:\n"
    "- artist_stage: a performer playing, singing or at the decks\n"
    "- crowd_party: a crowd or people partying together\n"
    "- dancers: people whose dancing is the point\n"
    "- people_fashion: people posing, portraits, couples, outfits\n"
    "- vehicles: a vehicle is the main thing\n"
    "- city_street: streets, buildings, a skyline\n"
    "- nature: landscape, sky, water, plants\n"
    "- objects_detail: one object or a detail\n"
    "- abstract_neon: shapes, lights or patterns rather than a scene\n"
    "- animals: an animal is the main thing\n"
    "- action_sports: a person doing a sport or a stunt\n"
    "- other: none of these\n\n"
    "Answer with JSON only, in this order:\n"
    '{"description": "<one literal sentence of at most 20 words: what is in it, where, and the light>", "angle": "<one camera word from the list>", '
    '"subject": "<one subject id from the list>", "sure": <true or false>}\n'
    'Set "sure" to false when the subject could be more than one of the list, or you cannot tell.'
)

# One image for the whole app (the module imports fastapi at top level). The model is baked in,
# so a job never waits on a download.
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .pip_install("fastapi==0.115.12", "onnxruntime==1.20.1", "pillow==11.1.0", "numpy==2.2.6")
    .pip_install("torch==2.6.0", index_url="https://download.pytorch.org/whl/cpu")
    .pip_install("transformers==4.56.2", "sentencepiece==0.2.0", "protobuf==5.29.3")
    .run_commands(
        f"python -c \"from transformers import AutoModel, AutoProcessor; AutoModel.from_pretrained('{SEER}'); AutoProcessor.from_pretrained('{SEER}')\"",
        "mkdir -p /models",
        # GitHub's release host now and then answers 5xx; the checksum below proves the file is whole.
        f"for try in 1 2 3 4 5; do python -c \"import urllib.request; urllib.request.urlretrieve('{MODEL_URL}', '{MODEL_PATH}')\" && break; sleep 5; done",
        f"echo '{MODEL_MD5}  {MODEL_PATH}' | md5sum -c -",
    )
)
# The reader's own image, for a GPU: the model is baked in too.
reader_image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("fastapi==0.115.12", "pillow==11.1.0", "numpy==2.2.6", "torch==2.6.0", "torchvision==0.21.0")
    .pip_install("transformers==4.56.2", "accelerate==1.10.1")
    .run_commands(f"python -c \"from huggingface_hub import snapshot_download; snapshot_download('{READER}')\"")
)
app = modal.App(APP)
secret = modal.Secret.from_name("mumoo-music-bridge")


def authorized(request: Request) -> None:
    import os

    bridge = os.environ.get("MUMOO_MUSIC_BRIDGE_SECRET") or ""
    if len(bridge) < 32 or (request.headers.get("authorization") or "") != f"Bearer {bridge}":
        raise HTTPException(401, "Unauthorized.")


def storage_link(value: object) -> str:
    link = urlparse(str(value))
    if link.scheme != "https" or not STORAGE_HOST.match(link.hostname or ""):
        raise ValueError("link")
    return link.geturl()


def download(link: str, destination: Path) -> None:
    request = urllib.request.Request(link)
    size = 0
    with urllib.request.urlopen(request, timeout=120) as response, destination.open("wb") as out:
        while chunk := response.read(1 << 20):
            size += len(chunk)
            if size > SOURCE_LIMIT:
                raise PrepareError("That file is too large.")
            out.write(chunk)


def upload(link: str, data: bytes, content_type: str) -> None:
    request = urllib.request.Request(link, data=data, method="PUT", headers={"Content-Type": content_type})
    with urllib.request.urlopen(request, timeout=120):
        pass


class PrepareError(Exception):
    """A problem with the person's file, in words they can read."""


def run(cmd: list[str], timeout: int, stream: str = "stdout") -> str:
    try:
        done = subprocess.run(cmd, check=True, capture_output=True, timeout=timeout)
    except subprocess.CalledProcessError:
        raise PrepareError("That file could not be read as a photo, video or GIF.") from None
    except subprocess.TimeoutExpired:
        raise PrepareError("That file took too long to prepare.") from None
    return (done.stderr if stream == "stderr" else done.stdout).decode("utf-8", errors="replace")


@functools.lru_cache(maxsize=1)
def segmenter():
    import onnxruntime

    return onnxruntime.InferenceSession(MODEL_PATH, providers=["CPUExecutionProvider"])


def cutout(source: Path) -> bytes:
    """U2-Net's saliency map of the photo, as the mask PNG (white where the subject is)."""
    import numpy
    from PIL import Image

    picture = Image.open(source).convert("RGB")
    size = picture.size
    scaled = numpy.asarray(picture.resize((320, 320), Image.Resampling.LANCZOS), dtype=numpy.float32)
    scaled = scaled / max(float(scaled.max()), 1e-6)
    scaled = (scaled - (0.485, 0.456, 0.406)) / (0.229, 0.224, 0.225)
    session = segmenter()
    saliency = session.run(None, {session.get_inputs()[0].name: scaled.transpose(2, 0, 1)[None].astype(numpy.float32)})[0][0, 0]
    low, high = float(saliency.min()), float(saliency.max())
    mask = Image.fromarray(((saliency - low) / max(high - low, 1e-6) * 255).astype(numpy.uint8)).resize(size, Image.Resampling.LANCZOS)
    mask.thumbnail((MASK_SIDE, MASK_SIDE))
    out = io.BytesIO()
    mask.save(out, format="PNG")
    return out.getvalue()


def strength(odds: float) -> float:
    """SigLIP's odds for a phrase as 0 (not seen) to 1 (clearly seen), on a log scale from FAINT to CLEAR."""
    import math

    if odds <= FAINT:
        return 0.0
    return round(min(1.0, math.log(odds / FAINT) / math.log(CLEAR / FAINT)), 2)


def looks_from(odds: dict[str, float]) -> dict[str, float]:
    """Each look's strength, from the best odds of its phrasings; looks not seen at all are left out."""
    found = {look: strength(max(odds[phrase] for phrase in phrases)) for look, phrases in LOOKS.items()}
    return {look: value for look, value in found.items() if value > 0}


def seen_from(odds: dict[str, float]) -> list[str]:
    """The suggested tags: the words seen clearly enough, most likely first."""
    ranked = sorted(((odds[word], word) for word in SEEN_WORDS if odds[word] >= SEEN_AT), reverse=True)
    return [word for _, word in ranked[:MOST_SEEN]]


def boards_from(odds: dict[str, float]) -> dict[str, float]:
    """How much the picture looks like each board, from the best odds of its phrases; boards it does not look like are left out."""
    found = {board: strength(max(odds[phrase] for phrase in phrases)) for board, (_, phrases) in BOARD_SCENES.items() if phrases}
    return {board: value for board, value in found.items() if value > 0}


def reading_from(answer: str) -> dict | None:
    """The reader's answer as {description, subject (one of SUBJECTS), angle (one of ANGLES, or None), sure}, or None when it said
    nothing usable."""
    found = re.search(r"\{.*\}", answer, re.S)
    try:
        data = json.loads(found[0]) if found else None
    except json.JSONDecodeError:
        data = None
    if not isinstance(data, dict):
        # A cut-off or loosely written answer still says its fields; each is read on its own.
        data = {key: value for key, value in re.findall(r'"(description|angle|subject)"\s*:\s*"([^"]*)"', answer)}
        data["sure"] = re.search(r'"sure"\s*:\s*true', answer) is not None
    description = " ".join(data["description"].split())[:200] if isinstance(data.get("description"), str) else ""
    subject = data.get("subject") if data.get("subject") in SUBJECT_SCENES else None
    if not subject and not description:
        return None
    angle = data.get("angle") if data.get("angle") in ANGLES else None
    return {"description": description, "subject": subject or "other", "angle": angle, "sure": data.get("sure") is True and subject is not None}


def subjects_from(odds: dict[str, float]) -> dict[str, float]:
    """How much SigLIP sees each subject, from the best odds of its phrases; subjects it does not see are left out."""
    found = {subject: strength(max(odds[phrase] for phrase in phrases)) for subject, phrases in SUBJECT_SCENES.items() if phrases}
    return {subject: value for subject, value in found.items() if value > 0}


def checked(reading: dict | None, subjects: dict[str, float]) -> dict | None:
    """The reading with `agrees`: false when SigLIP clearly sees another subject and not the one the reader named (shown to the admin)."""
    if not reading:
        return None
    top = sorted(subjects, key=subjects.get, reverse=True)
    subject = reading["subject"]
    agrees = (subject == "other" or not top or subjects[top[0]] < SUBJECT_CLEAR or subjects.get(subject, 0) >= SUBJECT_SEEN
              or subject in top[:SUBJECT_TOP])
    return {**reading, "agrees": agrees}


def asked() -> dict[str, str]:
    """Every phrase SigLIP is asked about, by its key: a look's phrasing, "__" and a tag, "__board:" and a board's phrase, or
    "__subject:" and a subject's."""
    keys = {phrase: phrase for phrases in LOOKS.values() for phrase in phrases}
    keys |= {f"__{word}": word for word in SEEN_WORDS}
    keys |= {f"__board:{phrase}": phrase for _, phrases in BOARD_SCENES.values() for phrase in phrases}
    keys |= {f"__subject:{phrase}": phrase for phrases in SUBJECT_SCENES.values() for phrase in phrases}
    return keys


@functools.lru_cache(maxsize=1)
def seer():
    """The model and every phrase it is asked about, read once per container."""
    import torch
    from transformers import AutoModel, AutoProcessor

    model = AutoModel.from_pretrained(SEER).eval()
    processor = AutoProcessor.from_pretrained(SEER)
    keys = asked()
    phrases = sorted(keys)
    texts = [f"This is a photo of {keys[phrase]}." for phrase in phrases]
    with torch.no_grad():
        encoded = processor(text=texts, padding="max_length", max_length=64, return_tensors="pt")
        text = model.get_text_features(**encoded)
    return model, processor, phrases, text / text.norm(dim=-1, keepdim=True)


# Any of these GPUs holds the model; L4s are sometimes all taken, and then an item would wait for one.
@app.cls(image=reader_image, gpu=["L4", "A10G", "L40S"], min_containers=0, max_containers=4, scaledown_window=120, timeout=600)
class Reader:
    """Qwen2.5-VL, which says in a sentence what a picture shows, its subject and its camera angle. Only woken by uploads."""

    @modal.enter()
    def load(self) -> None:
        import torch
        from transformers import AutoProcessor, Qwen2_5_VLForConditionalGeneration

        self.model = Qwen2_5_VLForConditionalGeneration.from_pretrained(READER, torch_dtype=torch.bfloat16, device_map="cuda").eval()
        self.processor = AutoProcessor.from_pretrained(READER, max_pixels=READER_PIXELS)

    @modal.method()
    def read(self, stills: list[bytes]) -> dict | None:
        import torch
        from PIL import Image

        images = [Image.open(io.BytesIO(still)).convert("RGB") for still in stills]
        messages = [{"role": "user", "content": [*({"type": "image"} for _ in images), {"type": "text", "text": READER_ASK}]}]
        prompt = self.processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        inputs = self.processor(text=[prompt], images=images, return_tensors="pt").to("cuda")
        with torch.no_grad():
            out = self.model.generate(**inputs, max_new_tokens=300, do_sample=False)
        return reading_from(self.processor.batch_decode(out[:, inputs.input_ids.shape[1]:], skip_special_tokens=True)[0])


def read(frames: list) -> dict | None:
    """The reader's answer for these frames (a few spread across a clip), or None when it could not answer: the item is still described."""
    step = max(1, len(frames) // READER_STILLS)
    stills = []
    for frame in frames[::step][:READER_STILLS]:
        small = frame.copy()
        small.thumbnail((READER_SIDE, READER_SIDE))
        out = io.BytesIO()
        small.save(out, format="JPEG", quality=88)
        stills.append(out.getvalue())
    call = Reader().read.spawn(stills)
    try:
        return call.get(timeout=READER_WAIT)
    except Exception:  # noqa: BLE001 - the reader is a help, never a reason to fail the item (the server asks again later)
        call.cancel()
        return None


def frames_of(file: Path, directory: Path) -> list:
    """The picture itself, or FRAMES stills spread across a clip."""
    from PIL import Image, UnidentifiedImageError

    try:
        return [Image.open(file).convert("RGB")]
    except UnidentifiedImageError:
        pass
    seconds = seconds_of(file) or 1.0
    frames = []
    for index in range(FRAMES):
        still = directory / f"frame{index}.jpg"
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{seconds * (index + 0.5) / FRAMES:.3f}", "-i", str(file), "-frames:v", "1", str(still)], 60)
        if still.exists():
            frames.append(Image.open(still).convert("RGB"))
    if not frames:
        raise PrepareError("That file could not be read as a photo, video or GIF.")
    return frames


def describe(file: Path, directory: Path) -> dict:
    """What the picture is seen to show anywhere in it (the best frame for each phrase)."""
    import torch

    model, processor, phrases, text = seer()
    frames = frames_of(file, directory)
    with torch.no_grad():
        pixels = processor(images=frames, return_tensors="pt")
        image = model.get_image_features(**pixels)
        image = image / image.norm(dim=-1, keepdim=True)
        odds = torch.sigmoid(image @ text.T * model.logit_scale.exp() + model.logit_bias).max(dim=0).values.tolist()
        likeness = image.mean(dim=0)
        likeness = likeness / likeness.norm()
    by_phrase = dict(zip(phrases, odds))
    subjects = subjects_from({phrase: by_phrase[f"__subject:{phrase}"] for phrases in SUBJECT_SCENES.values() for phrase in phrases})
    return {
        "looks": looks_from(by_phrase),
        "seen": seen_from({word: by_phrase[f"__{word}"] for word in SEEN_WORDS}),
        "boards": boards_from({phrase: by_phrase[f"__board:{phrase}"] for _, phrases in BOARD_SCENES.values() for phrase in phrases}),
        "subjects": subjects,
        "embedding": [round(value, 4) for value in likeness.tolist()],
        "reading": checked(read(frames), subjects),
    }


def shots_from(log: str, milliseconds: int, dark_ms: int = 0) -> list[list[int]]:
    """The video's shots as [start, end] in ms, from the scene changes ffmpeg reported. Shots under 0.8 s join their neighbour.
    The first shot starts after the dark opening (`opening_dark_ms`); when too little of it is left, the next shot opens the clip."""
    cuts = sorted({round(float(t) * 1000) for t in re.findall(r"pts_time:([0-9.]+)", log)})
    edges = [0, *[cut for cut in cuts if 0 < cut < milliseconds], milliseconds]
    out: list[list[int]] = []
    for start, end in zip(edges, edges[1:]):
        if out and end - start < MIN_SHOT_MS:
            out[-1][1] = end
        else:
            out.append([start, end])
    if len(out) > 1 and out[0][1] - out[0][0] < MIN_SHOT_MS:
        out[1][0] = 0
        out.pop(0)
    if dark_ms > 0:
        if out[0][1] - dark_ms >= MIN_SHOT_MS // 2 or len(out) == 1:
            out[0][0] = min(dark_ms, out[0][1] - 200)
        else:
            out.pop(0)
    return out[:MAX_SHOTS]


def motion_from(log: str) -> float | None:
    """How much a clip moves: the mean change of brightness from one frame to the next (signalstats YDIF, 0-255, at 30 fps and 160 high),
    leaving out the biggest tenth, which are its cuts and flashes. None when no frame was measured."""
    changes = sorted(float(value) for value in re.findall(r"lavfi\.signalstats\.YDIF=([0-9.]+)", log))[1:]
    if not changes:
        return None
    kept = changes[: max(1, int(len(changes) * 0.9))]
    return round(sum(kept) / len(kept), 2)


def measure(clip: Path) -> float | None:
    """`motion_from` a prepared clip (for clips prepared before it was measured)."""
    return motion_from(run([
        "ffmpeg", "-hide_banner", "-i", str(clip), "-an",
        "-vf", f"fps=30,scale=-2:160,{MOVED}", "-f", "null", "-",
    ], 300, stream="stderr"))


def opening_dark_ms(log: str) -> int:
    """How long a clip opens on black or fades in, in ms, from the brightness of its first frames (signalstats YAVG, 0-255).
    A clip that is dark all the way through (a night scene) is not dark at its opening: nothing is skipped."""
    frames = [(round(float(t) * 1000), float(y)) for t, y in re.findall(r"pts_time:([0-9.]+)[^\n]*\n[^\n]*?lavfi\.signalstats\.YAVG=([0-9.]+)", log)]
    if not frames:
        return 0
    levels = sorted(y for _, y in frames)
    lit = levels[int(len(levels) * 0.9)]
    if lit < DARK_Y:
        return 0
    bar = max(DARK_Y, lit * LIT_SHARE)
    first_lit = next(t for t, y in frames if y >= bar)
    return min(first_lit, MOST_DARK_MS)


def dark_opening(clip: Path) -> int:
    """`opening_dark_ms` of the prepared clip; a clip whose opening cannot be read is played from its start, as before."""
    try:
        log = run([
            "ffmpeg", "-hide_banner", "-t", str(DARK_SCAN_SECONDS), "-i", str(clip), "-an",
            "-vf", "scale=-2:90,signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-f", "null", "-",
        ], 60, stream="stderr")
    except PrepareError:
        return 0
    return opening_dark_ms(log)


def seconds_of(path: Path) -> float:
    return float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)], 60).strip() or 0)


# How a clip is made smaller when the first copy is over CLIP_MAX_BYTES (busy footage: crowds, lights, smoke): lighter, then lighter and shorter.
LIGHTER = [(22, "8M", MAX_SECONDS), (27, "4M", MAX_SECONDS), (30, "3M", 30)]


# How much each frame changed from the one before, written to the log (`motion_from`).
MOVED = "signalstats,metadata=print:key=lavfi.signalstats.YDIF"


def encode(source: Path, clip: Path, crf: int = 22, rate: str = "8M", seconds: int = MAX_SECONDS) -> str:
    """The small H.264 copy (at most `seconds` long) and the scene detector's log, from one pass over `source`."""
    # One pass over the source: the picture is decoded once and goes to the small H.264 copy and, scaled down, to the scene detector.
    return run([
        "ffmpeg", "-y", "-hide_banner", "-i", str(source), "-t", str(seconds), "-an",
        "-filter_complex",
        "[0:v]fps=30,split=2[full][look];"
        # Full HD at most (never enlarged): the cloud render is 1080x1920, and a clip kept at 720 wide came out soft.
        "[full]scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p[small];"
        # The first frame is always kept (it is at 0, which is no cut): a video of one shot has no scene change, and an output that receives no frame makes ffmpeg fail.
        f"[look]scale=-2:160,split=2[cuts][moves];[cuts]select='gt(scene,{SCENE_THRESHOLD})+eq(n,0)',showinfo[scenes];[moves]{MOVED},nullsink",
        "-map", "[small]", "-c:v", "libx264", "-preset", "veryfast", "-crf", str(crf), "-maxrate", rate, "-bufsize", f"{int(rate[:-1]) * 2}M",
        "-g", "10", "-bf", "0", "-movflags", "+faststart", str(clip),
        "-map", "[scenes]", "-f", "null", "-",
    ], 300, stream="stderr")


# Some cameras and editors write a video's colour space as "reserved", which ffmpeg then refuses ("Invalid color space"). The picture itself is fine:
# the same video is copied (no re-encode) with the usual colours written in.
COLOUR_TAGS = {
    "h264": "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
    "hevc": "hevc_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
}


def with_colours(source: Path, directory: Path) -> Path | None:
    """`source` copied with its colour space written in, or None when that is not the problem we know how to mend (another codec)."""
    codec = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "default=nw=1:nk=1", str(source)], 60).strip()
    tag = COLOUR_TAGS.get(codec)
    if not tag:
        return None
    fixed = directory / "tagged.mp4"
    run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(source), "-map", "0:v:0", "-c", "copy", "-bsf:v", tag, str(fixed)], 120)
    return fixed


def size_from(answer: str) -> list[int]:
    """[width, height] from ffprobe's csv answer. A stream with side data (iPhone HDR) gets extra empty fields: "1080x1920x"."""
    found = re.match(r"\s*(\d+)x(\d+)", answer)
    if not found:
        raise PrepareError("That file could not be read as a photo, video or GIF.")
    return [int(found[1]), int(found[2])]


def size_of(path: Path) -> list[int]:
    """[width, height] of the first video stream, as ffmpeg decodes it (a phone video turned sideways is already turned)."""
    return size_from(run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", str(path)], 60))


def motion(source: Path, directory: Path) -> tuple[bytes, bytes, list[list[int]], list[int], float | None]:
    # A longer video keeps its first MAX_SECONDS (an ad uses a few seconds of it); GIFs sometimes report no duration.
    seconds = min(seconds_of(source), MAX_SECONDS)
    clip = directory / "clip.mp4"
    readable = source
    for crf, rate, most in LIGHTER:
        try:
            log = encode(readable, clip, crf, rate, most)
        except PrepareError:
            fixed = with_colours(source, directory)
            if fixed is None or readable == fixed:
                raise
            readable = fixed
            log = encode(readable, clip, crf, rate, most)
        if not clip.exists() or clip.stat().st_size < 1000:
            raise PrepareError("That video has nothing to show.")
        if clip.stat().st_size <= CLIP_MAX_BYTES:
            break
    else:
        raise PrepareError("That video is too detailed to prepare. Try a shorter one.")
    seconds = min(seconds, seconds_of(clip))
    milliseconds = round(seconds_of(clip) * 1000)
    if milliseconds < 500:
        raise PrepareError("That video is too short to use.")
    dark = dark_opening(clip) / 1000
    poster = directory / "poster.jpg"
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", str(min(dark + 1.0, max(dark, seconds / 2))), "-i", str(clip),
        "-frames:v", "1", "-q:v", "3", str(poster),
    ], 60)
    # The clip is never enlarged, so its size is the source's (up to full HD): what the person's pictures are really made of.
    return clip.read_bytes(), poster.read_bytes(), shots_from(log, milliseconds, round(dark * 1000)), size_of(clip), motion_from(log)


def small_copy(clip: Path, directory: Path) -> bytes:
    """The clip at most SMALL_WIDTH wide: the same frames at the same times (no trim, no new frame rate), so the shelf shows what the cloud renders."""
    small = directory / "small.mp4"
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(clip), "-an",
        "-vf", f"scale='min({SMALL_WIDTH},iw)':-2,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-maxrate", "1500k", "-bufsize", "3M",
        "-g", "10", "-bf", "0", "-movflags", "+faststart", str(small),
    ], 300)
    if not small.exists() or small.stat().st_size < 1000:
        raise PrepareError("That video has nothing to show.")
    return small.read_bytes()


@app.function(image=image, cpu=4, memory=4096, min_containers=0, max_containers=6, scaledown_window=60, timeout=600)
def prepare(kind: str, source: str, puts: dict[str, str]) -> dict:
    """Returns {"ok": True, "bytes": {output: size}, "shots": [[start_ms, end_ms], ...], "width", "height", "motion" (video or GIF only)},
    for "measure" {"ok": True, "motion": `motion_from` or None},
    for `describe` {"ok": True, "looks": {look: 0..1}, "seen": [tag, ...], "boards": {board: 0..1}, "subjects": {subject: 0..1},
    "embedding": [768 numbers], "reading": {description, subject, angle, sure, agrees} or None}, or {"ok": False, "error": words for the person}."""
    with tempfile.TemporaryDirectory(prefix="mumoo-prepare-") as name:
        directory = Path(name)
        file = directory / "source"
        try:
            download(source, file)
            if kind == "describe":
                return {"ok": True, **describe(file, directory)}
            if kind == "measure":
                return {"ok": True, "motion": measure(file)}
            if kind == "photo":
                made = {"cutout": (cutout(file), "image/png")}
            elif kind == "small":
                made = {"small": (small_copy(file, directory), "video/mp4")}
            else:
                clip, poster, found, size, moved = motion(file, directory)
                made = {"motion": (clip, "video/mp4"), "poster": (poster, "image/jpeg")}
                if "small" in puts:
                    clip_file = directory / "clip.mp4"
                    made["small"] = (small_copy(clip_file, directory), "video/mp4")
            for output, (data, content_type) in made.items():
                upload(puts[output], data, content_type)
            return {"ok": True, "bytes": {output: len(data) for output, (data, _) in made.items()}, **({"shots": found, "width": size[0], "height": size[1], "motion": moved} if kind == "motion" else {})}
        except PrepareError as problem:
            return {"ok": False, "error": str(problem)}
        except Exception:  # noqa: BLE001 - anything else is ours, not the person's
            traceback.print_exc()
            return {"ok": False, "error": "We could not prepare that file. Try another."}


@app.function(image=image, secrets=[secret], timeout=30, scaledown_window=10)
@modal.fastapi_endpoint(method="POST", docs=False)
async def submit(request: Request):
    authorized(request)
    try:
        body = await request.json()
        kind = body["kind"]
        if kind not in OUTPUTS or not OUTPUTS[kind] <= set(body["puts"]) <= OUTPUTS[kind] | OPTIONAL.get(kind, set()):
            raise ValueError("kind")
        source = storage_link(body["source"])
        puts = {output: storage_link(link) for output, link in body["puts"].items()}
    except (KeyError, TypeError, ValueError, json.JSONDecodeError):
        raise HTTPException(400, "Expected a kind, a source link and output links.") from None
    call = await prepare.spawn.aio(kind, source, puts)
    return {"id": call.object_id}


@app.function(image=image, secrets=[secret], timeout=30, scaledown_window=10)
@modal.fastapi_endpoint(method="GET", docs=False)
async def status(request: Request, id: str = ""):
    authorized(request)
    if not CALL_RE.match(id):
        raise HTTPException(400, "Invalid job id.")
    call = modal.FunctionCall.from_id(id)
    try:
        result = await call.get.aio(timeout=0)
    except TimeoutError:
        return Response(content=json.dumps({"status": "running"}), status_code=202, media_type="application/json")
    except modal.exception.OutputExpiredError:
        raise HTTPException(410, "This job expired.") from None
    except Exception:  # noqa: BLE001
        raise HTTPException(502, "Preparing failed.") from None
    return result


@app.local_entrypoint()
def smalls(jobs: str, results: str) -> None:
    """Small copies for clips prepared before they were made: `jobs` is a JSON file of [{id, source, put}] (links that already expire),
    `results` where {id: true | words} is written. Run by creative/scripts/make-small-clips.mjs."""
    items = json.loads(Path(jobs).read_text())
    answers = prepare.starmap([("small", storage_link(item["source"]), {"small": storage_link(item["put"])}) for item in items], return_exceptions=True)
    out = {}
    for item, answer in zip(items, answers):
        out[item["id"]] = True if isinstance(answer, dict) and answer.get("ok") else (answer.get("error") if isinstance(answer, dict) else str(answer))
    Path(results).write_text(json.dumps(out))
    print(f"{sum(value is True for value in out.values())} of {len(items)} small copies made")


@app.local_entrypoint()
def motions(jobs: str, results: str) -> None:
    """How much each clip prepared before it was measured moves: `jobs` is a JSON file of [{id, source}] (links that already expire),
    `results` where {id: number | None | words} is written. Run by creative/scripts/measure-motion.mjs."""
    items = json.loads(Path(jobs).read_text())
    answers = prepare.starmap([("measure", storage_link(item["source"]), {}) for item in items], return_exceptions=True)
    out = {}
    for item, answer in zip(items, answers):
        out[item["id"]] = answer.get("motion") if isinstance(answer, dict) and answer.get("ok") else (answer.get("error") if isinstance(answer, dict) else str(answer))
    Path(results).write_text(json.dumps(out))
    print(f"{sum(isinstance(value, (int, float)) for value in out.values())} of {len(items)} clips measured")


@app.local_entrypoint()
def describes(jobs: str, results: str) -> None:
    """Looks at library items again with the current models: `jobs` is a JSON file of [{id, source}] (links that already expire),
    `results` where {id: describe's answer | words} is written. Run by creative/scripts/reread-library.mjs."""
    items = json.loads(Path(jobs).read_text())
    answers = prepare.starmap([("describe", storage_link(item["source"]), {}) for item in items], return_exceptions=True)
    out = {}
    for item, answer in zip(items, answers):
        out[item["id"]] = answer if isinstance(answer, dict) and answer.get("ok") else (answer.get("error") if isinstance(answer, dict) else str(answer))
    Path(results).write_text(json.dumps(out))
    print(f"{sum(isinstance(value, dict) for value in out.values())} of {len(items)} items described")
