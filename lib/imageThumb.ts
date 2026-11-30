// Catalog/service photos are stored in the Supabase `images` bucket as
// `<name>.jpg`, and a small ~360px thumbnail is uploaded next to each new one as
// `<name>_t.jpg`. Small list/grid tiles load the thumbnail (cheap to download &
// decode); the big card and full-screen viewer keep the original. No DB change —
// the thumb URL is derived from the original, and photos uploaded before this
// feature simply have no `_t` file (ThumbImage falls back to the original).
export function thumbOf(url?: string): string | undefined {
  if (!url || !url.includes('/object/public/images/')) return url;
  // insert `_t` before the .jpg extension, preserving any query string
  return url.replace(/\.jpg(\?|$)/i, '_t.jpg$1');
}
