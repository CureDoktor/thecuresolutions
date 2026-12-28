/** Stands in for this site, so that "is it on this site?" can be answered without knowing the address. */
const THIS_SITE = 'https://this-site.invalid';

/**
 * Where to send somebody after they sign in: a path on this site, or the front page.
 *
 * The answer comes from parsing the value the way a browser will, not from looking at
 * its first characters: a browser drops tabs and newlines, so "/\t/evil.example" reads
 * as "//evil.example" and leaves the site.
 */
export function safePath(next: string | null): string {
  if (!next) return '/';
  let url: URL;
  try {
    url = new URL(next, THIS_SITE);
  } catch {
    return '/';
  }
  return url.origin === THIS_SITE ? `${url.pathname}${url.search}${url.hash}` : '/';
}
