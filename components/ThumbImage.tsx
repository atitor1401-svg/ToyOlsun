import React, { useEffect, useState } from 'react';
import { Image, type ImageProps } from 'expo-image';
import { thumbOf } from '@/lib/imageThumb';

type Props = { uri?: string } & Omit<ImageProps, 'source'>;

/**
 * Loads the small `_t` thumbnail for a photo and, if it is missing (photos
 * uploaded before thumbnails, or a failed thumb upload), falls back to the full
 * image exactly once — so there is no broken tile and no infinite error loop.
 * Resets cleanly when `uri` changes (FlatList cell recycling).
 */
export default function ThumbImage({ uri, ...props }: Props) {
  const [src, setSrc] = useState<string | undefined>(() => thumbOf(uri));
  const [triedFull, setTriedFull] = useState(false);

  useEffect(() => {
    setSrc(thumbOf(uri));
    setTriedFull(false);
  }, [uri]);

  return (
    <Image
      source={src ? { uri: src } : undefined}
      cachePolicy="memory-disk"
      onError={() => {
        // thumb missing -> try the full image once; if that also fails, stop.
        if (!triedFull && uri && src !== uri) {
          setTriedFull(true);
          setSrc(uri);
        }
      }}
      {...props}
    />
  );
}
