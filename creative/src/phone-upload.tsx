import { SmartphoneIcon } from '@/components/icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { encode } from 'uqr';
import { Button } from './components/ui/button';
import { withAccess } from './staging-token';
import { friendlyError } from './friendly-error';

/**
 * "Send from your phone": a QR code that opens /phone, where the person picks the file on their phone. The site does not
 * work on phones, but music, photos and videos are often kept on them. When the file arrives it goes on exactly as if it
 * had been chosen here (`onFiles`: one song, or up to ten pictures), and is removed from storage (see netlify/lib/handoff.mjs).
 */
const POLL_MS = 2000;
const API = '/api/phone-handoff';

export type PhoneKind = 'song' | 'picture' | 'library';
const COPY: Record<PhoneKind, { ask: string; name: string }> = {
  song: { ask: 'pick your song or a video with it playing', name: 'Song from your phone' },
  picture: { ask: 'pick up to 10 photos, videos or GIFs', name: 'Picture from your phone' },
  library: { ask: 'pick up to 30 photos, videos or GIFs', name: 'From your phone' },
};
/** How the page asks the server about a handoff (`query` is `?kind=…` or `?id=…`): with staging access, unless it says otherwise. */
export type PhoneCall = (query: string, init?: RequestInit) => Promise<Response>;
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/wav': '.wav',
};

type Handoff = { id: string; phoneUrl: string; expiresAt: number };
type State = { step: 'idle' } | { step: 'starting' } | { step: 'waiting'; handoff: Handoff } | { step: 'receiving'; index: number; count: number } | { step: 'expired' } | { step: 'failed'; error: string };

function QrCode({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const { data, size } = encode(text, { border: 2 });
    return { size, path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
  }, [text]);
  return <svg viewBox={`0 0 ${size} ${size}`} className="size-44 rounded-md bg-white" shapeRendering="crispEdges" role="img" aria-label="QR code to open on your phone">
    <path d={path} fill="#000" />
  </svg>;
}

/** A file from the phone, read in pieces so a large video does not fail to open. */
async function download(url: string, name: string): Promise<File> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error();
  const type = response.headers.get('content-type') ?? '';
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  return new File(parts as BlobPart[], name + (EXTENSIONS[type] ?? ''), { type });
}

const withStagingAccess = (token: string): PhoneCall => (query, init = {}) =>
  withAccess(token, access => fetch(`${API}${query}`, { ...init, headers: { ...init.headers, 'x-mumoo-brain-access': access } }));

export function PhoneUpload({ token = '', kind, onFiles, call, disabled = false }: {
  token?: string; kind: PhoneKind; onFiles: (files: File[]) => void; call?: PhoneCall; disabled?: boolean;
}) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const ask = useRef(call ?? withStagingAccess(token));
  ask.current = call ?? withStagingAccess(token);
  const remove = (id: string) => void ask.current(`?id=${id}`, { method: 'DELETE' }).catch(() => {});

  async function start() {
    setState({ step: 'starting' });
    try {
      const response = await ask.current(`?kind=${kind}`, { method: 'POST' });
      const body = await response.json().catch(() => null) as (Handoff & { error?: string }) | null;
      if (!response.ok || !body?.id) throw new Error(body?.error ?? 'Couldn’t make the QR code. Try again.');
      setState({ step: 'waiting', handoff: body });
    } catch (cause) {
      setState({ step: 'failed', error: friendlyError(cause, 'Couldn’t make the QR code. Try again.') });
    }
  }

  const deliver = useRef(onFiles);
  deliver.current = onFiles;
  /** Leaving the page stops a delivery; the panel moving on from "waiting" (to "receiving") must not. */
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const waiting = state.step === 'waiting' ? state.handoff : null;
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let received = false;
    let timer: ReturnType<typeof setTimeout>;
    const receive = async (urls: string[]) => {
      received = true;
      const files: File[] = [];
      try {
        // One after another, read in pieces: a browser refuses to take a large video in one go (`response.blob()`).
        for (const [index, url] of urls.entries()) {
          setState({ step: 'receiving', index, count: urls.length });
          const file = await download(url, urls.length > 1 ? `${COPY[kind].name} ${index + 1}` : COPY[kind].name).catch(() => null);
          if (file) files.push(file);
        }
        if (files.length && mounted.current) deliver.current(files);
        const missed = urls.length - files.length;
        setState(!missed ? { step: 'idle' } : {
          step: 'failed',
          error: files.length ? `${missed} of ${urls.length} couldn’t open here. Send ${missed > 1 ? 'those' : 'that one'} again.` : 'It arrived but couldn’t open. Send it again.',
        });
      } finally {
        remove(waiting.id);
      }
    };
    const check = async () => {
      if (stopped) return;
      if (Date.now() > waiting.expiresAt) { setState({ step: 'expired' }); return; }
      try {
        const response = await ask.current(`?id=${waiting.id}`);
        if (response.status === 200) return void receive((await response.json() as { files: { url: string }[] }).files.map(file => file.url));
      } catch { /* a dropped poll is tried again */ }
      timer = setTimeout(check, POLL_MS);
    };
    timer = setTimeout(check, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      // Closed or expired before the files came: nothing may stay behind.
      if (!received) remove(waiting.id);
    };
  }, [waiting, token, kind]);

  if (state.step === 'idle' || state.step === 'starting') {
    return <Button variant="secondary" disabled={disabled || state.step === 'starting'} onClick={() => void start()}>
      <SmartphoneIcon aria-hidden="true" className="size-4" /> Send from your phone
    </Button>;
  }
  return <div className="flex flex-col items-center gap-3 rounded-[var(--radius-control)] bg-muted p-4 text-center">
    {state.step === 'waiting' && <>
      <QrCode text={state.handoff.phoneUrl} />
      <p className="m-0 text-sm">Scan with your phone’s camera, then {COPY[kind].ask}. Opens here.</p>
      <p className="m-0 text-xs text-muted-foreground">Code works for 15 minutes. Waiting for your phone…</p>
    </>}
    {state.step === 'receiving' && <p className="m-0 text-sm" role="status">{state.count > 1 ? `${state.count} files arrived. Opening ${state.index + 1} of ${state.count}…` : 'It arrived. Opening it…'}</p>}
    {state.step === 'expired' && <p className="m-0 text-sm">Code expired. Make a new one.</p>}
    {state.step === 'failed' && <p className="m-0 text-sm" role="alert">{state.error}</p>}
    <div className="flex gap-2">
      {(state.step === 'expired' || state.step === 'failed') && <Button onClick={() => void start()}>New code</Button>}
      {state.step !== 'receiving' && <Button variant="secondary" onClick={() => setState({ step: 'idle' })}>Close</Button>}
    </div>
  </div>;
}
