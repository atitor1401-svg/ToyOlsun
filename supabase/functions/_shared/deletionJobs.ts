// Deletes the files queued in public.deletion_jobs from Cloudflare R2 and
// Supabase Storage. Used by smooth-responder (right after an account is
// deleted) and by push-worker (retries). R2 keys come from function secrets.
import { AwsClient } from "npm:aws4fetch@1.0.20";
import { jobResult } from "./deletionLogic.ts";

const CDN_BASE = "https://cdn.toyolsun.world";

function r2() {
  const account = Deno.env.get("R2_ACCOUNT_ID");
  const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID");
  const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY");
  const bucket = Deno.env.get("R2_BUCKET");
  if (!account || !accessKeyId || !secretAccessKey || !bucket) return null;
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" });
  return { client, base: `https://${account}.r2.cloudflarestorage.com/${bucket}` };
}

async function purgeCdn(keys: string[]) {
  const token = Deno.env.get("CF_PURGE_TOKEN");
  const zone = Deno.env.get("CF_ZONE_ID");
  if (!token || !zone || !keys.length) return;
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ files: keys.slice(0, 30).map((k) => `${CDN_BASE}/${k}`) }),
  });
  if (!res.ok) console.warn("CDN purge failed:", res.status);
}

async function deleteR2(store: NonNullable<ReturnType<typeof r2>>, key: string): Promise<string | null> {
  try {
    const res = await store.client.fetch(`${store.base}/${key}`, { method: "DELETE" });
    return res.ok || res.status === 404 ? null : `r2_http_${res.status}`;
  } catch (e) {
    return String(e);
  }
}

/** Returns how many jobs finished and how many stay queued. */
export async function processDeletionJobs(db: any, userId: string | null = null) {
  const { data, error } = await db.rpc("claim_deletion_jobs", { p_limit: 200, p_user: userId });
  if (error) throw error;
  const jobs: { id: number; kind: string; key: string; attempts: number }[] = data || [];
  const results = new Map<number, string | null>();

  const files = jobs.filter((j) => j.kind === "storage_object");
  for (let i = 0; i < files.length; i += 100) {
    const part = files.slice(i, i + 100);
    const { error: removeError } = await db.storage.from("images").remove(part.map((j) => j.key));
    for (const j of part) results.set(j.id, removeError ? removeError.message : null);
  }

  const videos = jobs.filter((j) => j.kind === "r2_object");
  const store = r2();
  for (const j of videos) results.set(j.id, store ? await deleteR2(store, j.key) : "r2_secrets_missing");
  await purgeCdn(videos.filter((j) => results.get(j.id) === null).map((j) => j.key));

  let done = 0;
  for (const j of jobs) {
    const r = jobResult(j.attempts, results.get(j.id) ?? null);
    const { error: saveError } = await db.from("deletion_jobs").update({
      status: r.status, last_error: r.last_error, updated_at: new Date().toISOString(),
      ...(r.next_attempt_at ? { next_attempt_at: r.next_attempt_at } : {}),
    }).eq("id", j.id);
    if (saveError) throw saveError;
    if (r.status === "done") done++;
  }
  return { done, left: jobs.length - done };
}
