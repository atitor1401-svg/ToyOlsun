// Removes deleted media from Cloudflare's cache. The token (permission: Cache
// Purge, this zone only) and the zone id are Edge Function secrets.
import { purgeBodies, purgeError } from "./cdnPurgeLogic.ts";

/** null = done; otherwise why the cache may still hold the files. */
export async function purgeCdn(keys: string[]): Promise<string | null> {
  const bodies = purgeBodies(keys);
  if (!bodies.length) return null;
  const token = Deno.env.get("CF_PURGE_TOKEN");
  const zone = Deno.env.get("CF_ZONE_ID");
  if (!token || !zone) return "cdn_purge_not_configured";
  for (const body of bodies) {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      const error = purgeError(res.status, await res.json().catch(() => null));
      if (error) return error;
    } catch (e) {
      console.warn("CDN purge unreachable:", String(e));
      return "cdn_purge_unreachable";
    }
  }
  return null;
}
