import { LoaderCircleIcon } from '@/components/icons';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { accountFetch, authClient } from './account';
import { keep, recall } from './page-memory';
import { AccountColumn, AccountSection, EmptyState } from './account-section';
import { CREDITS_CHANGED } from './credit-events';
import { friendlyError } from './friendly-error';
import { Pager, usePages } from './account-pager';

/** Videos chosen together: what they took, and what came back for the ones that failed or were taken back before they started. */
type VideosEntry = {
  kind: 'videos'; id: string; at: string; videos: number;
  /** The free first video among them, which takes no credit. */
  free: number;
  credits: number; returned: number;
  making: number; made: number; failed: number; cancelled: number;
};
/** Videos given for an invite: `referral` for inviting a friend who paid, `referred` for joining with a friend's link. */
type BonusEntry = { kind: 'bonus'; id: string; at: string; credits: number; reason: 'referral' | 'referred'; revoked: boolean };
type Usage = { credits: number; freeVideo: boolean; entries: (VideosEntry | BonusEntry)[] };

/** While videos are being made the list follows them closely; otherwise it only looks again now and then. */
const MAKING_MS = 4000;
const IDLE_MS = 30_000;

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

function videosState(entry: VideosEntry) {
  if (entry.making) return `Making ${entry.making} of ${entry.videos}`;
  return [
    entry.made && `${entry.made} made`,
    entry.failed && `${entry.failed} failed`,
    entry.cancelled && `${entry.cancelled} cancelled`,
  ].filter(Boolean).join(' · ');
}

function Row({ title, detail, busy, amount, faded, badge }: { title: string; detail: string; busy?: boolean; amount: string; faded?: boolean; badge?: string }) {
  return <li className="flex items-center gap-4 rounded-[var(--radius-control)] bg-muted px-4 py-3">
    <div className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-sm font-medium">{title}</span>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {busy && <LoaderCircleIcon aria-hidden="true" className="size-3 motion-safe:animate-spin" />}
        {detail}
      </span>
    </div>
    {badge && <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{badge}</span>}
    <span className={cn('w-16 text-right text-sm font-medium tabular-nums', faded && 'text-muted-foreground line-through')}>{amount}</span>
  </li>;
}

/** The credits the person has, and every one they spent and got back, newest first, kept up to date while videos are being made. */
export default function CreditUsagePage() {
  const owner = authClient.useSession().data?.user.id;
  const [usage, setUsage] = useState<Usage | null>(() => recall<Usage>('credit-usage', owner));
  const [error, setError] = useState('');
  const { shown, page, pages, setPage } = usePages(usage?.entries);
  const making = usage?.entries.some(entry => entry.kind === 'videos' && entry.making > 0) ?? false;

  useEffect(() => {
    let live = true;
    const look = () => accountFetch('/api/credit-usage')
      .then(response => response.json() as Promise<Usage>)
      .then(result => { if (!live) return; keep('credit-usage', owner, result); setUsage(result); setError(''); })
      .catch(cause => { if (live) setError(friendlyError(cause, 'Your credit usage is unavailable right now. Try again soon.')); });
    void look();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void look(); }, making ? MAKING_MS : IDLE_MS);
    const onShow = () => { if (document.visibilityState === 'visible') void look(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener(CREDITS_CHANGED, onShow);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener(CREDITS_CHANGED, onShow);
    };
  }, [making]);

  return <AccountColumn compact>
    <AccountSection label="Credit usage" aside={usage && <span className="text-sm">
      <span className="font-semibold tabular-nums">{usage.credits.toLocaleString()}</span>
      <span className="text-muted-foreground"> {usage.credits === 1 ? 'credit' : 'credits'} left{usage.freeVideo ? ' · first video free' : ''}</span>
    </span>}>
      {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
      {usage === null && !error && <div aria-hidden="true" className="flex flex-col gap-3">
        {[0, 1, 2].map(row => <div key={row} className="h-14 animate-pulse rounded-[var(--radius-control)] bg-muted" />)}
      </div>}
      {usage?.entries.length === 0 && <EmptyState className="py-12">
        Nothing spent yet. Each video you make shows up here with the credit it took, and any credit you get back.
      </EmptyState>}
      {usage && usage.entries.length > 0 && <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-live="polite">
        {shown.map(entry => entry.kind === 'bonus'
          ? <Row key={entry.id} title={entry.reason === 'referral' ? 'Invite bonus: a friend joined' : 'Welcome bonus from your invite'}
            detail={entry.revoked ? `${when(entry.at)} · Taken back after a refund` : when(entry.at)}
            amount={`+${entry.credits.toLocaleString()}`} faded={entry.revoked} />
          : <Row key={entry.id} title={plural(entry.videos, 'video')} detail={`${when(entry.at)} · ${videosState(entry)}`} busy={entry.making > 0}
            badge={entry.returned ? `${plural(entry.returned, 'credit')} back` : undefined}
            amount={entry.credits - entry.returned > 0 ? `−${(entry.credits - entry.returned).toLocaleString()}` : entry.free ? 'Free' : '0'} />)}
      </ul>}
      <Pager page={page} pages={pages} onPage={setPage} />
    </AccountSection>
  </AccountColumn>;
}
