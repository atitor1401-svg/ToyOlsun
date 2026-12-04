// video — secure Cloudflare R2 video pipeline for Toy Olsun.
// The mobile app NEVER holds R2 credentials. It calls this function (with the
// user's Supabase JWT) to get short-lived presigned URLs:
//   action: "create"   -> presigned PUT url (upload straight to R2) + db row
//   action: "confirm"  -> verify the object landed in R2, mark video "ready"
//   action: "playback" -> public cdn.toyolsun.world url of a ready video
//   action: "delete"   -> remove the object from R2 and the db row (owner only)
// Reading is public through cdn.toyolsun.world; writing needs a presigned URL.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1.0.20";

// Cloudflare R2 credentials: Supabase function secrets, never in the code.
const R2_ACCOUNT_ID = Deno.env.get("R2_ACCOUNT_ID") ?? "";
const R2_ACCESS_KEY_ID = Deno.env.get("R2_ACCESS_KEY_ID") ?? "";
const R2_SECRET_ACCESS_KEY = Deno.env.get("R2_SECRET_ACCESS_KEY") ?? "";
const R2_BUCKET = Deno.env.get("R2_BUCKET") ?? "";
const R2_READY = !!(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET);
const R2_ENDPOINT = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

const MAX_SIZE = 60 * 1024 * 1024;              // 60 MB hard cap at request time
const CDN_BASE = "https://cdn.toyolsun.world";  // public R2 custom domain (cached video delivery)
const ALLOWED = ["video/mp4", "video/quicktime"];
const MAX_VIDEOS_PER_SERVICE = 3;               // product rule: one video per service

const aws = new AwsClient({ accessKeyId: R2_ACCESS_KEY_ID || "unset", secretAccessKey: R2_SECRET_ACCESS_KEY || "unset", service: "s3", region: "auto" });
const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function getUser(req: Request) {
  const authH = req.headers.get("Authorization") || "";
  if (!authH) return null;
  const u = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: authH } } });
  const { data } = await u.auth.getUser();
  return data?.user ?? null;
}

const r2Url = (key: string) => `${R2_ENDPOINT}/${R2_BUCKET}/${key}`;
async function presign(key: string, method: "PUT" | "GET", expires: number) {
  const signed = await aws.sign(
    new Request(`${r2Url(key)}?X-Amz-Expires=${expires}`, { method }),
    { aws: { signQuery: true } },
  );
  return signed.url;
}

// Drop a deleted object from Cloudflare's edge cache so cdn.toyolsun.world
// can no longer serve it. Env-gated: if the token/zone aren't set it skips
// silently, so deletes still work even before the secrets are configured.
async function purgeCdnCache(key: string) {
  const token = Deno.env.get("CF_PURGE_TOKEN");
  const zone = Deno.env.get("CF_ZONE_ID");
  if (!token || !zone) return;
  await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ files: [`${CDN_BASE}/${key}`] }),
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { body = await req.json(); } catch (_e) { /* ignore */ }
  const action = body.action;

  // ---- playback: public for READY videos of APPROVED services (guests OK) ----
  if (action === "playback") {
    const { data: v } = await admin.from("service_video").select("id,owner_id,object_key,status,service_id").eq("id", body.video_id).maybeSingle();
    if (!v) return json({ error: "not_found" }, 404);
    if (v.status !== "ready") return json({ error: "not_ready" }, 409);
    const { data: s } = await admin.from("service").select("status").eq("id", v.service_id).maybeSingle();
    if (s?.status !== "approved") {
      // not public yet — only the owner may preview it
      const u = await getUser(req);
      if (!u || u.id !== v.owner_id) return json({ error: "forbidden" }, 403);
    }
    // Stable, cached public URL via the R2 custom domain (cdn.toyolsun.world)
    // instead of a short-lived presigned URL — so the player caches the file
    // and doesn't re-download it on every open.
    const url = `${CDN_BASE}/${v.object_key}`;
    return json({ url });
  }

  // Playback needs only the public CDN; everything below talks to R2.
  if (!R2_READY) {
    console.error("R2 secrets are not set");
    return json({ error: "storage_not_configured" }, 500);
  }

  // ---- everything else needs an authenticated user ----
  const user = await getUser(req);
  if (!user) return json({ error: "unauthorized" }, 401);

  // ---- create: presigned upload url ----
  if (action === "create") {
    const serviceId = body.service_id;
    const contentType = String(body.content_type || "video/mp4");
    const size = Number(body.file_size || 0);
    if (!serviceId) return json({ error: "service_id required" }, 400);
    if (!ALLOWED.includes(contentType)) return json({ error: "unsupported_type" }, 400);
    if (!(size > 0) || size > MAX_SIZE) return json({ error: "size", max: MAX_SIZE }, 400);

    const { data: svc } = await admin.from("service").select("id,owner_id").eq("id", serviceId).maybeSingle();
    if (!svc || svc.owner_id !== user.id) return json({ error: "forbidden" }, 403);

    const { count } = await admin.from("service_video")
      .select("id", { count: "exact", head: true })
      .eq("service_id", serviceId).neq("status", "failed");
    if ((count ?? 0) >= MAX_VIDEOS_PER_SERVICE) return json({ error: "limit", max: MAX_VIDEOS_PER_SERVICE }, 409);

    const ext = contentType === "video/quicktime" ? "mov" : "mp4";
    const key = `videos/${serviceId}/${crypto.randomUUID()}.${ext}`;
    const upload_url = await presign(key, "PUT", 600);

    const { data: row, error } = await admin.from("service_video").insert({
      service_id: serviceId, owner_id: user.id, object_key: key, mime_type: contentType, file_size: size, status: "uploading",
    }).select("id").single();
    if (error) return json({ error: "db", detail: error.message }, 500);

    return json({ video_id: row.id, upload_url, object_key: key });
  }

  // ---- confirm: object is really in R2 -> ready ----
  if (action === "confirm") {
    const videoId = body.video_id;
    if (!videoId) return json({ error: "video_id required" }, 400);
    const { data: v } = await admin.from("service_video").select("id,owner_id,object_key").eq("id", videoId).maybeSingle();
    if (!v || v.owner_id !== user.id) return json({ error: "forbidden" }, 403);

    const head = await aws.fetch(r2Url(v.object_key), { method: "HEAD" });
    if (!head.ok) {
      await admin.from("service_video").update({ status: "failed" }).eq("id", videoId);
      return json({ error: "not_uploaded" }, 400);
    }
    await admin.from("service_video").update({
      status: "ready",
      duration: body.duration ?? null, width: body.width ?? null, height: body.height ?? null,
      thumbnail_url: body.thumbnail_url ?? null,
      updated_at: new Date().toISOString(),
    }).eq("id", videoId);
    return json({ ok: true });
  }

  // ---- delete: remove from R2 + db (owner only) ----
  if (action === "delete") {
    const videoId = body.video_id;
    const { data: v } = await admin.from("service_video").select("id,owner_id,object_key,thumbnail_key").eq("id", videoId).maybeSingle();
    if (!v || v.owner_id !== user.id) return json({ error: "forbidden" }, 403);
    await aws.fetch(r2Url(v.object_key), { method: "DELETE" }).catch(() => {});
    if (v.thumbnail_key) await aws.fetch(r2Url(v.thumbnail_key), { method: "DELETE" }).catch(() => {});
    await purgeCdnCache(v.object_key).catch(() => {}); // drop it from the CDN edge cache too
    await admin.from("service_video").delete().eq("id", videoId);
    return json({ ok: true });
  }

  return json({ error: "unknown_action" }, 400);
});
