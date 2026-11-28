import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

type Props = {
  images?: string[];
  width: number;              // container width
  hasVideo?: boolean;
  videoPoster?: string;
  /** flat tile index: 0 = video (when present), then the photos */
  onOpen?: (index: number) => void;
};

/**
 * Instagram-style compact media grid for the service detail sheet.
 * The video (when present) is the first tile with a play overlay; the rest
 * are photo thumbnails. Tapping a tile opens it in the full-screen viewer.
 */
export default function MediaGrid({ images = [], width, hasVideo, videoPoster, onOpen }: Props) {
  const gap = 4;
  const cell = Math.floor((width - gap * 2) / 3);

  const tiles: { type: 'video' | 'image'; uri?: string; i: number }[] = [];
  if (hasVideo) tiles.push({ type: 'video', uri: videoPoster, i: -1 });
  images.forEach((uri, i) => tiles.push({ type: 'image', uri, i }));

  return (
    <View style={[styles.grid, { width }]}>
      {tiles.map((t, idx) => (
        <Pressable
          key={idx}
          onPress={() => onOpen?.(idx)}
          style={({ pressed }) => [
            { width: cell, height: cell, borderRadius: 10, overflow: 'hidden', backgroundColor: '#EFECE6', marginBottom: gap },
            pressed && { opacity: 0.85 },
          ]}
        >
          {t.uri ? (
            <Image source={{ uri: t.uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
          ) : null}

          {t.type === 'video' && (
            <>
              <View style={styles.scrim} />
              <View style={styles.center} pointerEvents="none">
                <View style={styles.play}>
                  <Ionicons name="play" size={16} color="#1a1410" style={{ marginLeft: 2 }} />
                </View>
              </View>
              <View style={styles.vtag} pointerEvents="none">
                <Ionicons name="videocam" size={11} color="#fff" />
              </View>
            </>
          )}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', columnGap: 4 },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.18)' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  play: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  vtag: { position: 'absolute', top: 6, right: 6 },
});
