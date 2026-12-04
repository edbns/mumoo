import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { arriveAt, expectArrival, noArrival } from './arrival';
import { FIELD } from '@/components/ui/field';
import { Reorder, useDragControls } from 'motion/react';
import { ExternalLinkIcon, EyeIcon, EyeOffIcon, GripVerticalIcon, PauseIcon, PlayIcon, SearchIcon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Iphone16Pro, SCREEN_RATIO, SCREEN_SHARE } from '@/components/ui/iphone-16-pro';
import { fanPage } from '../netlify/lib/fan-page.mjs';
import { authClient, checkSignInCode, sendSignInCode, signInWithGoogle } from './account';
import type { AccountPage } from './account-pages';
import { AccountSection } from './account-section';
import { AdTracking } from './ad-tracking';
import { AdsNextStep } from './smart-link-cta';
import { handSong } from './song-handoff';
import { SignInDialog } from './sign-in-dialog';
import { LinksSkeleton } from './links-skeleton';
import { AddressLine, Cover, iconButton, textButton } from './smart-link-parts';
import {
  EMPTY_DRAFT, LABELS, SERVICES, addressOf, draftOf, asLink, checkSlug, fieldsOf, isSearch, listLinks, lookupSong, publishDraft, saveDraft,
  searchSongs, startingDraft, suggestSlug,
  type AdTokens, type Draft, type LinkFields, type Published, type SearchResult, type ServiceRow,
} from './smart-links';
import { friendlyError } from './friendly-error';

/** How long typing rests before a name is checked or searched. */
const CHECK_PAUSE_MS = 400;
/** The phone's width on screen, and the width the fan page is laid out at inside it (an iPhone's). */
const PHONE_WIDTH = 320;
const PAGE_WIDTH = 390;

const field = FIELD;
const bare = (text: string) => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** One song (or artist) to choose: found by its name, or a guess for a Spotify link we were not sure of. */
type Choice = { key: string; kind?: 'artist'; title: string; artist: string | null; cover: string | null; preview: string | null; choose: () => void };

/**
 * Create Smart Link: one page for a song, or for the artist's profile (to grow their followers), with a button for every service.
 * One search box finds both: a pasted song or artist link, or a typed name listing artists and songs. Free, and open before signing in: the draft stays in this
 * browser, and only publishing asks the artist to sign in (Google or email). The phone on the right is the fan page itself.
 * A published link is opened here again from My Smart Links (`my-links-page.tsx`), which puts it in the draft.
 */
export default function LinksPage({ onNavigate }: { onNavigate: (page: AccountPage) => void }) {
  const session = authClient.useSession();
  const user = session.data?.user;
  const [draft, setDraft] = useState<Draft>(startingDraft);
  useEffect(() => saveDraft(draft), [draft]);
  const [busy, setBusy] = useState<'find' | 'pick' | 'publish' | null>(null);
  const [error, setError] = useState('');
  /** The page shows once the phone has drawn the fan page (or after a quarter second at most), so the two arrive together. */
  const [phoneReady, setPhoneReady] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setPhoneReady(true), 250); return () => clearTimeout(timer); }, []);
  const [published, setPublished] = useState<Published | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  /** Ad tokens typed for this link: only in memory, sent once with Publish. */
  const [tokens, setTokens] = useState<AdTokens>({});
  const player = usePreview();
  /** Publish was pressed while signed out: it goes ahead once they are signed in. */
  const publishWhenIn = useRef(false);
  const signInAddress = useRef('');
  /** The last link looked up, so a failed one is not tried again until it changes. */
  const triedLink = useRef('');

  const slug = useSlugCheck(draft.editing ? '' : draft.slug);
  const link = draft.link;
  const typedName = asLink(draft.url) ? '' : draft.url.trim();
  const found = useSongSearch(link ? '' : typedName);
  const profile = link?.kind === 'artist';
  const ready = Boolean(link && link.title.trim() && link.artist.trim() && link.services.some(row => !row.hidden)
    && (draft.editing || slug.free));

  async function run(kind: NonNullable<typeof busy>, work: () => Promise<void>) {
    setBusy(kind); setError('');
    try { await work(); } catch (cause) {
      setError(friendlyError(cause, 'That didn’t work. Try again in a sec.'));
    } finally { setBusy(null); }
  }

  function change(update: (current: Draft) => Draft) {
    setPublished(null);
    setDraft(update);
  }

  /** Fills the editor from the song behind `url`: a pasted link, or the Deezer link of a song chosen by name. */
  function lookUp(kind: 'find' | 'pick', url: string, pick?: string) {
    player.stop();
    if (kind === 'find') triedLink.current = url;
    void run(kind, async () => {
      const song = await lookupSong(url, pick);
      if (pick && !song.confident) throw new Error('That song doesn’t match this link’s title. Pick another or fix the details below.');
      const fields = fieldsOf(url, song);
      change(current => ({ ...current, link: fields, candidates: song.confident ? null : song.candidates ?? [],
        slug: current.editing ? current.slug : suggestSlug(fields.artist, fields.title) }));
    });
  }

  /** A link typed or edited by hand starts on its own once typing rests; a pasted one starts at once (`onPaste`). */
  const typedLink = link ? null : asLink(draft.url);
  useEffect(() => {
    if (!typedLink || busy !== null || triedLink.current === typedLink) return;
    const timer = window.setTimeout(() => lookUp('find', typedLink), CHECK_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [typedLink, busy]);

  function find(event: FormEvent) {
    event.preventDefault();
    const url = asLink(draft.url);
    if (url) lookUp('find', url);
    else if (!found.results?.[0] && typedName.length < 2) setError('Type a song or an artist, or paste a link.');
  }

  function edit(fields: Partial<LinkFields>) {
    change(current => current.link ? { ...current, link: { ...current.link, ...fields } } : current);
  }

  function setRow(service: ServiceRow['service'], row: Partial<ServiceRow>) {
    if (link) edit({ services: link.services.map(current => current.service === service ? { ...current, ...row } : current) });
  }

  function move(service: ServiceRow['service'], by: -1 | 1) {
    if (!link) return;
    const from = link.services.findIndex(row => row.service === service);
    const to = from + by;
    if (to < 0 || to >= link.services.length) return;
    const services = [...link.services];
    [services[from], services[to]] = [services[to], services[from]];
    edit({ services });
  }

  function publish() {
    if (!user) { publishWhenIn.current = true; setSigningIn(true); return; }
    expectArrival();
    void run('publish', async () => {
      const done = await publishDraft(draft, tokens).catch(cause => { noArrival(); throw cause; });
      setDraft(EMPTY_DRAFT);
      setTokens({});
      setPublished(done);
    });
  }
  // A link just published: the page glides to it and rings it, so the address to share is the first thing seen.
  const live = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (published) arriveAt(live.current, { cue: live.current?.firstElementChild });
  }, [published]);

  function createAnother() {
    player.stop();
    triedLink.current = '';
    setPublished(null);
    window.scrollTo({ top: 0 });
  }
  useEffect(() => {
    if (user) listLinks(user.id).catch(() => { /* My Smart Links fetches again and shows the error */ });
  }, [user?.id, published]);
  const publishLatest = useRef(publish);
  publishLatest.current = publish;
  useEffect(() => {
    if (user && publishWhenIn.current) { publishWhenIn.current = false; publishLatest.current(); }
  }, [user]);

  function startAgain() {
    player.stop();
    const wasEditing = Boolean(draft.editing);
    setDraft(EMPTY_DRAFT);
    setTokens({});
    setError('');
    triedLink.current = '';
    if (wasEditing) onNavigate('my-links');
  }

  const choices: Choice[] | null = link && draft.candidates?.length
    ? draft.candidates.map(candidate => ({ key: candidate.pick, ...candidate, preview: null, choose: () => lookUp('pick', link.source, candidate.pick) }))
    : !link && found.results
      ? found.results.map((result: SearchResult) => ({ key: result.url, ...result, choose: () => lookUp('pick', result.url) }))
      : null;
  const artistChoices: Choice[] | null = !link && found.artists?.length
    ? found.artists.map((result: SearchResult) => ({ key: result.url, ...result, choose: () => lookUp('pick', result.url) }))
    : null;
  // A typed song title can also be some artist's name: the songs come first then, the artists first otherwise.
  const songsFirst = Boolean(found.results?.[0] && bare(found.results[0].title) === bare(typedName));
  const artistList = artistChoices &&
    <SongChoices title={songsFirst ? 'Or make a link to an artist profile' : 'Make a link to your artist profile'} choices={artistChoices} busy={busy !== null} player={player} />;

  return <main className="relative mx-auto flex w-full max-w-[1120px] flex-col gap-4 px-6 pb-24 pt-6">
    {/* Cross-fades with the page, so there is never a blank moment between the two. */}
    <LinksSkeleton hidden={phoneReady} filled={Boolean(link)} className={`pointer-events-none absolute inset-x-0 top-0 transition-opacity duration-150 ${phoneReady ? 'opacity-0' : 'opacity-100'}`} />
    <div className={`flex flex-col gap-4 transition-opacity duration-150 ${phoneReady ? 'opacity-100' : 'opacity-0'}`}>
    <div className={`grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] ${published ? 'items-stretch' : 'items-start'}`}>
      {published ? <div ref={live} className="flex min-w-0 flex-col gap-4 lg:pb-9">
        <AccountSection className="flex-1" label={published.updated_at === published.created_at ? 'Your link is live' : 'Your changes are live'}>
          <AddressLine slug={published.slug} />
          <p className="m-0 text-sm text-muted-foreground">{published.link.kind === 'artist'
            ? 'Put it in your bio, on your socials, and under your YouTube videos. Track clicks by platform in My Smart Links.'
            : 'Share it anywhere. Track clicks by platform in My Smart Links.'}</p>
          {published.link.kind !== 'artist' && <AdsNextStep published={published} onStart={() => {
            handSong({ title: published.link.title, artist: published.link.artist, cover: published.link.cover });
            onNavigate('create');
          }} />}
        </AccountSection>
        <Button variant="secondary" className="h-[var(--control-height-md)] w-full" onClick={createAnother}>Create another smart link</Button>
      </div> : <div className="flex min-w-0 flex-col gap-4">
        <AccountSection label={draft.editing ? 'Editing your link' : !link ? 'Your song or artist profile' : profile ? 'Your artist profile' : 'Your song'} aside={(draft.url || link) &&
          <button type="button" className={textButton} onClick={startAgain}>{draft.editing ? 'Cancel' : 'Start again'}</button>}>
          {!draft.editing && !link && <p className="m-0 text-sm text-muted-foreground">One link for your track or your artist profile across Spotify, Apple Music, YouTube, and more.</p>}
          {!draft.editing && <form onSubmit={find} className="flex gap-2">
            <label className="m-0 flex h-[var(--control-height-md)] min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-control)] bg-muted px-3 font-normal focus-within:shadow-[0_0_0_2px_var(--focus-ring)]">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} aria-hidden />
              <input className="h-full w-full min-w-0 bg-transparent p-0 text-sm text-foreground outline-none placeholder:text-muted-foreground" type="text"
                aria-label="A song or artist: its name or link" placeholder="Paste a song or artist link—or type a song or artist" autoComplete="off" spellCheck={false}
                value={draft.url} onChange={event => { setError(''); change(current => ({ ...current, url: event.target.value, link: null, candidates: null })); }}
                onPaste={event => {
                  const pasted = asLink(event.clipboardData.getData('text'));
                  if (pasted && !draft.url.trim()) { event.preventDefault(); change(current => ({ ...current, url: pasted, link: null, candidates: null })); lookUp('find', pasted); }
                }} />
              {(busy === 'find' || (!link && typedName.length >= 2 && found.state === 'searching')) &&
                <span className="spinner shrink-0" role="status" aria-label="Looking it up" />}
            </label>
          </form>}
          {!link && typedName.length >= 2 && found.state === 'failed' && <p className="m-0 text-sm text-muted-foreground">{found.error}</p>}
          {!link && found.state === 'done' && !found.results?.length && !found.artists?.length && <p className="m-0 text-sm text-muted-foreground">Nothing found for “{typedName}”. Try artist + title, or paste a song or artist link.</p>}
          {!songsFirst && artistList}
          {choices && choices.length > 0 && <SongChoices title={link ? 'Not sure. Is this your song?' : artistChoices && !songsFirst ? 'Or pick a song' : 'Pick your song'} choices={choices}
            busy={busy !== null} player={player} />}
          {songsFirst && artistList}
          {link && draft.candidates && draft.candidates.length > 0 &&
            <button type="button" className={`${textButton} self-start`} onClick={() => change(current => ({ ...current, candidates: null }))}>None of these: I’ll fix the details</button>}
          {link && <div className={`grid gap-3 ${profile ? '' : 'sm:grid-cols-2'}`}>
            {!profile && <label className="m-0 flex flex-col gap-1.5 text-xs font-normal text-muted-foreground">Title
              <input className={field} value={link.title} maxLength={200} onChange={event => edit({ title: event.target.value })} />
            </label>}
            <label className="m-0 flex flex-col gap-1.5 text-xs font-normal text-muted-foreground">{profile ? 'Artist name' : 'Artist'}
              <input className={field} value={link.artist} maxLength={200}
                onChange={event => edit(profile ? { artist: event.target.value, title: event.target.value } : { artist: event.target.value })} />
            </label>
          </div>}
          {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
        </AccountSection>

        {link && <AccountSection label="Buttons">
          <p className="m-0 text-sm text-muted-foreground">{profile
            ? 'Drag to change the order. “Search” buttons open a search for your name — paste your profile or channel link to send fans straight there.'
            : 'Drag to change the order. “Search” buttons open a search for your song — paste the direct link to send fans straight there.'}</p>
          <Reorder.Group axis="y" values={link.services} onReorder={services => edit({ services })} className="m-0 flex list-none flex-col gap-2 p-0">
            {link.services.map(row => <ServiceEditor key={row.service} row={row} own={profile ? 'Profile' : 'Song'}
              onChange={changes => setRow(row.service, changes)} onMove={by => move(row.service, by)} />)}
          </Reorder.Group>
        </AccountSection>}

        {link && <AdTracking key={draft.editing ?? 'new'} ids={draft.ads} saved={draft.tokensSaved} tokens={tokens}
          onIds={ads => change(current => ({ ...current, ads }))} onTokens={next => { setPublished(null); setTokens(next); }} />}

        {link && <AccountSection label="Address">
          {draft.editing
            ? <><AddressLine slug={draft.editing} /><p className="m-0 text-sm text-muted-foreground">The address stays the same so where you shared it keeps working.</p></>
            : <>
              <label className="m-0 flex h-[var(--control-height-md)] items-center gap-0 rounded-[var(--radius-control)] bg-muted pl-3 text-sm font-normal text-muted-foreground focus-within:shadow-[0_0_0_2px_var(--focus-ring)]">
                <span className="shrink-0">{location.host}/l/</span>
                <input className="h-full w-full min-w-0 bg-transparent p-0 pr-3 text-sm text-foreground outline-none" aria-label="Your link’s name" value={draft.slug} maxLength={40} autoCapitalize="off" spellCheck={false}
                  onChange={event => change(current => ({ ...current, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-') }))} />
              </label>
              <p role="status" className={`m-0 text-sm ${slug.free ? 'text-primary' : slug.error ? 'text-destructive' : 'text-muted-foreground'}`}>
                {!draft.slug ? 'Choose a name for your link.' : slug.free ? 'This name is free.' : slug.error || 'Checking…'}
              </p>
            </>}
          <div className="flex items-center justify-end gap-3">
            {!user && <span className="text-sm text-muted-foreground">You’ll sign in to publish.</span>}
            <Button className="h-[var(--control-height-md)] px-5" disabled={!ready || busy !== null} onClick={publish}>
              {busy === 'publish' ? 'Publishing…' : draft.editing ? 'Save changes' : 'Publish'}
            </Button>
          </div>
        </AccountSection>}
      </div>}

      <PhonePreview link={link ?? (published ? draftOf(published).link : null)} slug={link ? draft.editing ?? draft.slug : published?.slug ?? draft.slug} onReady={() => setPhoneReady(true)} />
    </div>
    </div>

    <SignInDialog open={signingIn} onClose={() => setSigningIn(false)}
      onSendCode={async email => { await sendSignInCode(email); signInAddress.current = email; }}
      onCheckCode={async code => { await checkSignInCode(signInAddress.current, code); return true; }}
      onGoogle={async () => { await signInWithGoogle(); await session.refetch(); }} />
  </main>;
}

/** One button of the fan page: dragged by its handle (or moved with the arrow keys on it), its link, and shown or hidden. */
function ServiceEditor({ row, own, onChange, onMove }: {
  row: ServiceRow; own: string; onChange: (changes: Partial<ServiceRow>) => void; onMove: (by: -1 | 1) => void;
}) {
  const drag = useDragControls();
  const label = LABELS[row.service];
  const opens = row.url.startsWith('https://');
  function keys(event: KeyboardEvent) {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); onMove(event.key === 'ArrowUp' ? -1 : 1); }
  }
  return <Reorder.Item value={row} dragListener={false} dragControls={drag}
    className={`relative flex items-center gap-2 rounded-[var(--radius-control)] bg-card p-1.5 ${row.hidden ? 'opacity-50' : ''}`}>
    <button type="button" className={`${iconButton} cursor-grab touch-none active:cursor-grabbing`} aria-label={`Move ${label}: drag or use the up/down arrow keys`}
      onPointerDown={event => drag.start(event)} onKeyDown={keys}><GripVerticalIcon className="size-4" /></button>
    <img src={`/logos/${row.service}.svg`} alt="" className="size-6 shrink-0 object-contain" draggable={false} />
    <span className="w-28 shrink-0 truncate text-sm font-medium">{label}</span>
    <input className={field} type="url" aria-label={`${label} link`} value={row.url}
      onChange={event => onChange({ url: event.target.value, exact: !isSearch(event.target.value) })} />
    <span className={`w-14 shrink-0 text-center text-xs ${row.exact ? 'text-primary' : 'text-muted-foreground'}`}>{row.exact ? own : 'Search'}</span>
    <span className="flex shrink-0 items-center gap-1">
      <a className={`${iconButton} ${opens ? '' : 'pointer-events-none opacity-30'}`} href={opens ? row.url : undefined} target="_blank" rel="noreferrer"
        aria-label={`Open the ${label} link in a new tab`} aria-disabled={!opens}><ExternalLinkIcon className="size-4" /></a>
      <button type="button" className={iconButton} aria-label={row.hidden ? `Show ${label}` : `Hide ${label}`} aria-pressed={row.hidden}
        onClick={() => onChange({ hidden: !row.hidden })}>{row.hidden ? <EyeOffIcon className="size-4" /> : <EyeIcon className="size-4" />}</button>
    </span>
  </Reorder.Item>;
}

function SongChoices({ title, choices, busy, player }: { title: string; choices: Choice[]; busy: boolean; player: Preview }) {
  return <div className="flex flex-col gap-2">
    <p className="m-0 text-sm">{title}</p>
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {choices.map(choice => <li key={choice.key} className="flex items-center gap-2 rounded-[var(--radius-control)] bg-muted p-1.5 pr-2">
        <button type="button" disabled={busy} onClick={choice.choose}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[calc(var(--radius-control)-4px)] bg-transparent p-0 text-left text-sm hover:opacity-80 disabled:opacity-50">
          <Cover src={choice.cover} size="size-11" round={choice.kind === 'artist'} />
          <span className="min-w-0"><span className="block truncate font-medium">{choice.title}</span><span className="block truncate text-muted-foreground">{choice.kind === 'artist' ? 'Artist profile' : choice.artist}</span></span>
        </button>
        {choice.preview && <PlayButton playing={player.playing === choice.preview} onClick={() => player.toggle(choice.preview!)} />}
        <Button size="sm" variant="secondary" disabled={busy} onClick={choice.choose}>Choose</Button>
      </li>)}
    </ul>
  </div>;
}

function PlayButton({ playing, onClick }: { playing: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} aria-label={playing ? 'Pause preview' : 'Play preview'}
    className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-foreground p-0 text-background hover:opacity-90">
    {playing ? <PauseIcon className="size-3.5 fill-current" /> : <PlayIcon className="ml-0.5 size-3.5 fill-current" />}
  </button>;
}

/** The fan page itself, on an iPhone: what fans will see, with the preview playing from its own button. */
function PhonePreview({ link, slug, onReady }: { link: LinkFields | null; slug: string; onReady: () => void }) {
  const shown = link ?? EXAMPLE;
  const html = useResting(fanPage(shown, addressOf(slug || 'your-song'), location.origin, { inPhone: true }), 250);
  const scale = (PHONE_WIDTH * SCREEN_SHARE) / PAGE_WIDTH;
  return <aside aria-label="Preview" className="flex flex-col items-center gap-4 lg:sticky lg:top-20">
    <Iphone16Pro className="w-[320px] max-w-full">
      <iframe title="Your fan page" srcDoc={html} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" onLoad={onReady}
        className="block origin-top-left border-0" style={{ width: PAGE_WIDTH, height: PAGE_WIDTH * SCREEN_RATIO, transform: `scale(${scale})` }} />
    </Iphone16Pro>
    <p className="m-0 text-center text-xs text-muted-foreground">{link ? 'What fans see.' : 'Search for your track or your artist name to preview your link.'}</p>
  </aside>;
}

const EXAMPLE: LinkFields = {
  source: '', title: 'Your song', artist: 'Artist name', cover: null, preview: null, isrc: null,
  services: SERVICES.map(service => ({ service, url: '#', hidden: false, exact: false })),
};

/** One preview playing at a time, from any list. */
type Preview = { playing: string | null; toggle: (url: string) => void; stop: () => void };
function usePreview(): Preview {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  function stop() { audio.current?.pause(); setPlaying(null); }
  function toggle(url: string) {
    if (playing === url) { stop(); return; }
    audio.current?.pause();
    const next = new Audio(url);
    next.onended = () => setPlaying(null);
    audio.current = next;
    setPlaying(url);
    next.play().catch(() => setPlaying(null));
  }
  return { playing, toggle, stop };
}

/** Songs and artists for a typed name, searched once the typing rests. */
function useSongSearch(name: string) {
  const [state, setState] = useState<{ name: string; results?: SearchResult[]; artists?: SearchResult[]; error?: string } | null>(null);
  useEffect(() => {
    if (name.length < 2) return;
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      searchSongs(name, stop.signal).then(({ songs, artists }) => setState({ name, results: songs, artists }),
        (cause: Error) => { if (!stop.signal.aborted) setState({ name, error: friendlyError(cause, 'Search is down for a moment. Try again soon.') }); });
    }, CHECK_PAUSE_MS);
    return () => { stop.abort(); window.clearTimeout(timer); };
  }, [name]);
  if (state?.name !== name) return { state: 'searching' as const };
  return state.error ? { state: 'failed' as const, error: state.error } : { state: 'done' as const, results: state.results, artists: state.artists };
}

/** `value`, once it has stopped changing for `ms`: the phone reloads its page only when the typing rests. */
function useResting<T>(value: T, ms: number) {
  const [resting, setResting] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setResting(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return resting;
}

/** Whether the wanted name is free, checked once the typing rests. */
function useSlugCheck(name: string) {
  const [state, setState] = useState<{ name: string; free: boolean; error?: string } | null>(null);
  useEffect(() => {
    if (!name) return;
    let live = true;
    const timer = window.setTimeout(() => {
      checkSlug(name).then(result => { if (live) setState({ name, ...result }); }, (cause: Error) => { if (live) setState({ name, free: false, error: friendlyError(cause, 'Couldn’t check that name. Try again in a sec.') }); });
    }, CHECK_PAUSE_MS);
    return () => { live = false; window.clearTimeout(timer); };
  }, [name]);
  return state?.name === name ? state : { name, free: false };
}
