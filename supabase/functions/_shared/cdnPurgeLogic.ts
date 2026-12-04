// What to ask Cloudflare to forget (pure, unit-tested).
export const CDN_HOST = "cdn.toyolsun.world";
export const MAX_PER_REQUEST = 100; // Cloudflare limit

// Only our own media objects; anything else is never sent to the purge API.
const MEDIA_KEY = /^(videos|thumbs)\/\d+\/[A-Za-z0-9-]+\.(mp4|mov|jpg)$/;

const chunk = <T>(list: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += MAX_PER_REQUEST) out.push(list.slice(i, i + MAX_PER_REQUEST));
  return out;
};

/** Request bodies for the purge API: the exact addresses, and the same paths as
 *  prefixes so that variants with "?..." are dropped too. */
export function purgeBodies(keys: string[]): ({ files: string[] } | { prefixes: string[] })[] {
  const wanted = [...new Set(keys)].filter((k) => MEDIA_KEY.test(k));
  return [
    ...chunk(wanted).map((part) => ({ files: part.map((k) => `https://${CDN_HOST}/${k}`) })),
    ...chunk(wanted).map((part) => ({ prefixes: part.map((k) => `${CDN_HOST}/${k}`) })),
  ];
}

/** null = Cloudflare accepted; otherwise the reason. */
export function purgeError(httpStatus: number, body: any): string | null {
  if (httpStatus === 200 && body?.success === true) return null;
  const detail = body?.errors?.[0]?.code ?? body?.errors?.[0]?.message ?? "";
  return `cdn_purge_${httpStatus}${detail ? `_${detail}` : ""}`.slice(0, 120);
}
