// Secure video upload/playback helper. The app never holds Cloudflare R2
// credentials — it asks the `video` Edge Function for short-lived presigned
// URLs and uploads the file straight to R2.
import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { supabase } from './supabase';

// Guarded native module — present in the next build, absent in the current
// dev client. When absent, the video poster falls back to a service photo.
let VT: any = null;
try { VT = require('expo-video-thumbnails'); } catch (_e) { VT = null; }

// Guarded native compressor (present in the next build). Reliably transcodes
// to ~720p H.264 so uploads aren't 50+ MB. Absent -> original is uploaded.
let Compressor: any = null;
try { Compressor = require('react-native-compressor'); } catch (_e) { Compressor = null; }

// One day: a deleted video must also disappear from phones and browsers soon
// (their copies cannot be cleared from the server).
const CACHE_ONE_DAY = 'public, max-age=86400';

function reportCover(reason: unknown) {
  console.warn('Video cover failed:', reason);
  Sentry.captureMessage(`video cover failed: ${String((reason as any)?.message ?? reason)}`, 'warning');
}

/** Uploads the cover to the address the server chose. */
async function putCover(uploadUrl: string, fileUri: string) {
  const res = await FileSystem.uploadAsync(uploadUrl, fileUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': CACHE_ONE_DAY },
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`cover_upload_${res.status}`);
}

/** Only while the deployed server does not yet offer a cover address. */
async function uploadCoverToStorage(serviceId: number, fileUri: string): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' });
  const fileName = `partners/video-thumb/${serviceId}-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from('images').upload(fileName, decode(base64), { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return supabase.storage.from('images').getPublicUrl(fileName).data.publicUrl;
}

const FN_URL = 'https://xokarxcpcjvmassjheka.supabase.co/functions/v1/video';
const ANON = 'sb_publishable_AqCQzEaXNamJ_2VH8UdM3Q_cyF5yFmn';
export const MAX_VIDEO_SIZE = 60 * 1024 * 1024; // 60 MB
export const MAX_VIDEO_SECONDS = 60;

// `guestOk`: the server answers this action for visitors who are not signed in (only watching a
// video). Everything else still needs a signed-in user. (Restored from 1.2.3, commit e1248fc.)
async function call(action: string, payload: Record<string, unknown>, guestOk = false) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token && !guestOk) throw new Error('not_authenticated');
  const res = await fetch(FN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), apikey: ANON },
    body: JSON.stringify({ action, ...payload }),
  });
  if (res.status === 401 && token) {
    // If the server no longer knows this session, this signs the phone out.
    await supabase.auth.getUser();
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error('session_ended');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json?.error || 'request_failed'), { status: res.status, info: json });
  return json;
}

export type UploadOpts = { contentType?: string; onProgress?: (fraction: number) => void };

/** Uploads a local video file to R2 for a service and returns the video id. */
export async function uploadServiceVideo(serviceId: number, fileUri: string, opts: UploadOpts = {}): Promise<string> {
  // Compress to ~720p H.264 first (native lib; skipped when absent -> original).
  let srcUri = fileUri;
  let contentType = opts.contentType || (fileUri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4');
  let base = 0; // progress offset: compression fills 0..0.5, upload fills base..1
  try {
    if (Compressor?.Video?.compress) {
      const out = await Compressor.Video.compress(
        fileUri,
        { compressionMethod: 'manual', maxSize: 1280, bitrate: 2500000 },
        (p: number) => { opts.onProgress?.(Math.min(0.5, p * 0.5)); },
      );
      if (out) { srcUri = out; contentType = 'video/mp4'; base = 0.5; }
    }
  } catch (_e) { /* compression failed — upload original */ }
  const info = await FileSystem.getInfoAsync(srcUri);
  const size = (info as any)?.size || 0;
  if (!size) throw new Error('empty_file');
  if (size > MAX_VIDEO_SIZE) throw Object.assign(new Error('too_large'), { max: MAX_VIDEO_SIZE });

  const { video_id, upload_url, thumb_upload_url } = await call('create', { service_id: serviceId, content_type: contentType, file_size: size });

  const task = FileSystem.createUploadTask(
    upload_url,
    srcUri,
    {
      httpMethod: 'PUT',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: { 'Content-Type': contentType, 'Cache-Control': CACHE_ONE_DAY },
    },
    (p) => {
      if (opts.onProgress && p.totalBytesExpectedToSend > 0) {
        opts.onProgress(Math.min(1, base + (1 - base) * (p.totalBytesSent / p.totalBytesExpectedToSend)));
      }
    },
  );
  const res = await task.uploadAsync();
  if (!res || res.status < 200 || res.status >= 300) {
    throw Object.assign(new Error('upload_failed'), { status: res?.status });
  }
  // The cover is required, but a failure must not lose the uploaded video: the
  // service photo is shown instead and the cover is made later (ensureCover).
  let thumbnail_url: string | undefined;
  try {
    const cover = await localVideoThumb(srcUri);
    if (!cover) reportCover('frame not created');
    else if (thumb_upload_url) await putCover(thumb_upload_url, cover);
    else thumbnail_url = await uploadCoverToStorage(serviceId, cover);
  } catch (e) {
    reportCover(e);
  }
  await call('confirm', { video_id, thumbnail_url });
  return video_id as string;
}

/** Makes the missing cover of an already uploaded video; returns its address. */
export async function ensureCover(videoId: string): Promise<string | undefined> {
  if (!VT?.getThumbnailAsync) return undefined;
  try {
    const frame = await localVideoThumb(await getPlaybackUrl(videoId));
    if (!frame) { reportCover('frame not created'); return undefined; }
    const { upload_url } = await call('thumbnail_upload', { video_id: videoId });
    await putCover(upload_url, frame);
    const { thumbnail_url } = await call('set_thumbnail', { video_id: videoId });
    return thumbnail_url;
  } catch (e) {
    reportCover(e);
    return undefined;
  }
}

export async function deleteServiceVideo(videoId: string) {
  return call('delete', { video_id: videoId });
}

/** The latest non-failed video row for a service (or null). */
export async function getServiceVideo(serviceId: number): Promise<{ id: string; status: string; thumbnail_url?: string } | null> {
  const { data } = await supabase
    .from('service_video')
    .select('id,status,thumbnail_url')
    .eq('service_id', serviceId)
    .neq('status', 'failed')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as any) || null;
}

/** All non-failed videos for a service (oldest first). */
/** Local thumbnail frame for preview before upload (needs native lib). */
export async function localVideoThumb(videoUri: string): Promise<string | undefined> {
  if (!VT?.getThumbnailAsync) return undefined;
  try { const { uri } = await VT.getThumbnailAsync(videoUri, { time: 1000, quality: 0.6 }); return uri; } catch (_e) { return undefined; }
}

export async function getServiceVideos(serviceId: number): Promise<{ id: string; status: string; thumbnail_url?: string }[]> {
  const { data } = await supabase
    .from('service_video')
    .select('id,status,thumbnail_url')
    .eq('service_id', serviceId)
    .neq('status', 'failed')
    .order('created_at', { ascending: true });
  return (data as any) || [];
}

/** Short-lived playback URL for a ready video. */
export async function getPlaybackUrl(videoId: string): Promise<string> {
  // Guests can watch too: the server serves ready videos of approved services to anyone.
  const { url } = await call('playback', { video_id: videoId }, true);
  return url;
}
