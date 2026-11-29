import { useEffect, useState } from 'react';
import type { LyricCue } from './composition';
import { clipToWav16k, runLyricsJob } from './lyrics-cloud';

/**
 * A song marked instrumental is still listened to (the owner's call of 29 Nov 2026): the creator only chose not to show words, so when
 * the clip has words we read them and match the footage to them as for any song. They are never drawn: no card shows them, none of the
 * templates made of the lyrics is dealt, and the creator never sees them. `undefined` while listening.
 */
export type HeardLyrics = { cues: LyricCue[]; language?: string };

/** Fewer words than this is the model hearing a voice in the music, not a song with words. */
const FEW_WORDS = 4;
const NOTHING: HeardLyrics = { cues: [] };

export function useHeardLyrics(token: string, audio: AudioBuffer | undefined, clipStartMs: number, clipMs: number, enabled: boolean): HeardLyrics | undefined {
  const key = `${clipStartMs}:${clipMs}`;
  const [heard, setHeard] = useState<{ key: string; audio: AudioBuffer; lyrics: HeardLyrics }>();
  const active = enabled && Boolean(token) && Boolean(audio);

  useEffect(() => {
    if (!active || !audio) return;
    const controller = new AbortController();
    clipToWav16k(audio, clipStartMs, clipMs)
      .then(wav => runLyricsJob({ token, wav, clipMs, signal: controller.signal }))
      .then(result => {
        const cues = result.words.map(({ text, startMs, endMs }) => ({ text, startMs, endMs }));
        setHeard({ key, audio, lyrics: cues.length >= FEW_WORDS ? { cues, ...(result.language ? { language: result.language } : {}) } : NOTHING });
      })
      // Not heard is no words: the song is made as the instrumental it was marked.
      .catch(() => { if (!controller.signal.aborted) setHeard({ key, audio, lyrics: NOTHING }); });
    return () => controller.abort();
    // `key` covers the clip's window.
  }, [active, token, audio, key]);

  if (!active) return NOTHING;
  return heard?.key === key && heard.audio === audio ? heard.lyrics : undefined;
}
