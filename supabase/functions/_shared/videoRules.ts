// Pure rules for video covers (unit-tested). The server chooses the cover's name
// and checks what was really uploaded; a URL sent by the app is not trusted.

export const MAX_THUMB_BYTES = 1024 * 1024;
export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

/** videos/<service>/<id>.mp4 -> thumbs/<service>/<id>.jpg */
export function thumbKeyFor(objectKey: string): string | null {
  const m = /^videos\/(\d+)\/([A-Za-z0-9-]+)\.(mp4|mov)$/.exec(objectKey);
  return m ? `thumbs/${m[1]}/${m[2]}.jpg` : null;
}

export interface FileProbe {
  status: number;
  contentType: string | null;
  contentRange: string | null;
  contentLength: string | null;
  bytes: Uint8Array; // the first bytes of the file
}

/** A real JPEG of sensible size. */
export function isAcceptableCover(p: FileProbe): boolean {
  if (p.status !== 200 && p.status !== 206) return false;
  if (!(p.contentType || "").toLowerCase().startsWith("image/jpeg")) return false;
  const fromRange = /\/(\d+)$/.exec(p.contentRange || "")?.[1];
  const total = Number(fromRange ?? p.contentLength ?? 0);
  if (!(total > 0) || total > MAX_THUMB_BYTES) return false;
  return p.bytes.length >= 3 && p.bytes[0] === 0xff && p.bytes[1] === 0xd8 && p.bytes[2] === 0xff;
}

/** Builds up to 1.2.1 upload the cover to our Storage and send its address:
 *  only the exact place those builds use, for the same service, is accepted. */
export function isLegacyCoverUrl(url: unknown, supabaseUrl: string, serviceId: number): url is string {
  if (typeof url !== "string") return false;
  const prefix = `${supabaseUrl}/storage/v1/object/public/images/partners/video-thumb/${serviceId}-`;
  return url.startsWith(prefix) && /^\d+\.jpg$/.test(url.slice(prefix.length));
}
