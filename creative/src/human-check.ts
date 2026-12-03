/**
 * Cloudflare Turnstile in the browser: a one-use token proving a person asked, sent with requests that email a stranger
 * (netlify/lib/turnstile.mjs checks it). Nearly everyone passes unseen; when Cloudflare does want a tick, its box appears in the
 * page's `[data-human-check]` spot. Without a site key (the local preview) no token is asked for.
 */

const SITE_KEY = import.meta.env.TURNSTILE_SITE_KEY as string | undefined;
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Long enough to tick the box when Cloudflare asks for it. */
const WAIT_MS = 120_000;

export const HUMAN_HEADER = 'x-human-check';

type Turnstile = {
  render(container: HTMLElement, options: {
    sitekey: string; action: string; appearance: 'interaction-only'; theme: 'dark'; 'refresh-expired': 'never';
    callback(token: string): void; 'error-callback'(code: string): boolean; 'timeout-callback'(): void; 'before-interactive-callback'(): void;
  }): string | undefined;
  remove(id: string): void;
};

let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => {
      const turnstile = (window as unknown as { turnstile?: Turnstile }).turnstile;
      if (turnstile) resolve(turnstile); else reject(new Error('Turnstile missing'));
    };
    script.onerror = () => reject(new Error('Turnstile blocked'));
    document.head.append(script);
  }).catch((cause: unknown) => { loading = null; throw cause; });
  return loading;
}

/** A token lasts five minutes from when Cloudflare gives it; one asked for ahead is used only while well inside that. */
const AHEAD_MS = 4 * 60_000;
/** A token being asked for ahead of the request that will carry it. */
let ahead: { action: string; at: number; token: Promise<string> } | null = null;

/**
 * Asks Cloudflare for the token of `action` as the form opens, while the person types, so pressing Send does not wait for the
 * check. A tick box Cloudflare wants then shows up already, in the form.
 */
export function warmHumanCheck(action: string) {
  if (!SITE_KEY || (ahead && ahead.action === action && Date.now() - ahead.at < AHEAD_MS)) return;
  const token = issue(SITE_KEY, action);
  ahead = { action, at: Date.now(), token };
  token.catch(() => { if (ahead?.token === token) ahead = null; });
}

/** The form closed: a token asked for ahead is not waited for again (its tick box, if any, went with the form). */
export function dropHumanCheck() {
  ahead = null;
}

/** Headers carrying a fresh token for `action`, or none without a site key: the one asked for ahead, else a new one. Fails with the words to show. */
export async function humanHeaders(action: string): Promise<Record<string, string>> {
  if (!SITE_KEY) return {};
  const early = ahead && ahead.action === action && Date.now() - ahead.at < AHEAD_MS ? ahead.token : null;
  ahead = null;
  const key = SITE_KEY;
  const token = early ? await early.catch(() => issue(key, action)) : await issue(key, action);
  return { [HUMAN_HEADER]: token };
}

/** A token for `action`, each usable once. */
async function issue(sitekey: string, action: string): Promise<string> {
  const failed = new Error('Couldn’t check you’re a person. Turn off anything blocking challenges.cloudflare.com, then try again.');
  const turnstile = await loadTurnstile().catch(() => { throw failed; });
  let spot = document.querySelector<HTMLElement>('[data-human-check]');
  let own = false;
  if (!spot) {
    own = true;
    spot = document.createElement('div');
    spot.className = 'fixed bottom-4 left-1/2 z-[1000] -translate-x-1/2';
    document.body.append(spot);
  }
  // Folded away while Cloudflare checks unseen, so the popup holding it keeps its size; it opens only if a tick is asked for.
  const box = document.createElement('div');
  box.style.cssText = 'height:0;overflow:hidden';
  spot.append(box);
  let id: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(failed), WAIT_MS);
      id = turnstile.render(box, {
        sitekey, action, appearance: 'interaction-only', theme: 'dark', 'refresh-expired': 'never',
        callback: (value) => { clearTimeout(timer); resolve(value); },
        'error-callback': () => { clearTimeout(timer); reject(failed); return true; },
        'timeout-callback': () => { clearTimeout(timer); reject(failed); },
        'before-interactive-callback': () => { box.style.cssText = own ? '' : 'margin-top:12px'; },
      });
    });
  } finally {
    if (id) turnstile.remove(id);
    box.remove();
    if (own) spot.remove();
  }
}
