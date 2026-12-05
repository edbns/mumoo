/**
 * A smart link button's way into the service's app from inside another app's browser (Instagram, TikTok, Facebook…), where a plain
 * https link opens the service's website in that browser instead. On iOS the app's own scheme (the fan page goes on to the https link
 * if the app is not there); on Android an intent, which names the app and the https link to fall back on. Null where the service's
 * app takes no such link for this address (a short link, a SoundCloud page on iOS): the button stays the plain link.
 * No Node: the editor's phone builds the same page.
 */

/** Each service's Android app. */
const ANDROID = {
  spotify: 'com.spotify.music',
  apple: 'com.apple.android.music',
  youtube: 'com.google.android.youtube',
  youtubeMusic: 'com.google.android.apps.youtube.music',
  deezer: 'deezer.android.app',
  tidal: 'com.aspiro.tidal',
  soundcloud: 'com.soundcloud.android',
  amazon: 'com.amazon.mp3',
};

/** The hosts whose pages each app opens (short links go through a redirect first, which only a browser follows). */
const HOSTS = {
  spotify: ['open.spotify.com'],
  apple: ['music.apple.com'],
  youtube: ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'youtu.be'],
  youtubeMusic: ['music.youtube.com'],
  deezer: ['www.deezer.com', 'deezer.com'],
  tidal: ['tidal.com', 'listen.tidal.com'],
  soundcloud: ['soundcloud.com', 'm.soundcloud.com'],
  amazon: ['music.amazon.com'],
};

const SPOTIFY = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|artist|playlist|show|episode)\/([A-Za-z0-9]{22})\/?$/;
const DEEZER = /^\/(?:[a-z]{2}\/)?(track|album|artist|playlist)\/(\d{1,15})\/?$/;
const TIDAL = /^\/(?:browse\/)?(track|album|artist|playlist|video)\/([A-Za-z0-9-]{1,40})\/?$/;

/** The iOS app's own address for this page, or null. */
function iosLink(service, url) {
  const path = url.pathname;
  if (service === 'spotify') {
    const found = SPOTIFY.exec(path);
    return found ? `spotify:${found[1]}:${found[2]}` : null;
  }
  if (service === 'apple') return `music://music.apple.com${path}${url.search}`;
  if (service === 'youtube') {
    const video = url.hostname === 'youtu.be' ? path.slice(1) : url.searchParams.get('v');
    if (video && /^[\w-]{6,20}$/.test(video)) return `youtube://www.youtube.com/watch?v=${video}`;
    return /^\/(?:@[\w.-]{1,100}|channel\/[\w-]{1,40})\/?$/.test(path) ? `youtube://www.youtube.com${path}` : null;
  }
  if (service === 'youtubeMusic') return `youtubemusic://music.youtube.com${path}${url.search}`;
  if (service === 'deezer') {
    const found = DEEZER.exec(path);
    return found ? `deezer://www.deezer.com/${found[1]}/${found[2]}` : null;
  }
  if (service === 'tidal') {
    const found = TIDAL.exec(path);
    return found ? `tidal://${found[1]}/${found[2]}` : null;
  }
  return null;
}

/** `{ ios, android }` for a button's https link (either may be null), or null when the link is not one an app opens. */
export function appLinks(service, href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !HOSTS[service]?.includes(url.hostname)) return null;
  const ios = iosLink(service, url);
  const android = `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;package=${ANDROID[service]};S.browser_fallback_url=${encodeURIComponent(url.href)};end`;
  return { ios, android };
}

/** Another app's browser, where a plain link does not reach the service's app: Instagram, Facebook and Messenger, TikTok, Snapchat, X, LinkedIn, Line, Pinterest. */
export const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|musical_ly|Bytedance|TikTok|Snapchat|Twitter|LinkedInApp|\bLine\/|Pinterest/i;
