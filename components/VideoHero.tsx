import React from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

type Props = {
  poster?: string;
  width: number;
  /** e.g. "0:18" — shown bottom-right */
  duration?: string;
  onPress?: () => void;
  /** the video address is being fetched */
  busy?: boolean;
  /** the video could not be loaded: pressing tries again */
  failed?: boolean;
};

/**
 * Premium video poster used as the first slide of a service's media gallery.
 * This is the DESIGN (poster + play button + badges). Actual playback is a
 * native module (expo-video) wired in the build — tapping here calls onPress.
 */
export default function VideoHero({ poster, width, duration, onPress, busy, failed }: Props) {
  const [pressed, setPressed] = React.useState(false);
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={{ width, aspectRatio: 4 / 5, borderRadius: 12, overflow: 'hidden', backgroundColor: '#1a1410' }}
    >
      {poster ? (
        <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={250} />
      ) : null}

      {/* Soft top + bottom scrim so the controls stay readable on any photo */}
      <LinearGradient
        colors={['rgba(0,0,0,0.20)', 'rgba(0,0,0,0.00)', 'rgba(0,0,0,0.30)']}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Centered premium play button */}
      <View style={styles.center} pointerEvents="none">
        <View style={[styles.halo, pressed && styles.haloPressed]}>
          <View style={styles.btn}>
            {/* optical centering: nudge the triangle slightly right */}
            {busy ? (
              <ActivityIndicator color="#1a1410" />
            ) : (
              <Ionicons name={failed ? 'refresh' : 'play'} size={30} color="#1a1410" style={{ marginLeft: failed ? 0 : 3 }} />
            )}
          </View>
        </View>
      </View>

      {/* "VIDEO" tag */}
      <View style={styles.tag} pointerEvents="none">
        <Ionicons name="videocam" size={12} color="#fff" />
        <Text style={styles.tagText}>VİDEO</Text>
      </View>

      {duration ? (
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText}>{duration}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  halo: {
    width: 78, height: 78, borderRadius: 39,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center', justifyContent: 'center',
  },
  haloPressed: { transform: [{ scale: 0.92 }], backgroundColor: 'rgba(255,255,255,0.30)' },
  btn: {
    width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  tag: {
    position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: 'rgba(0,0,0,0.42)', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999,
  },
  tagText: { color: '#fff', fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  badge: {
    position: 'absolute', bottom: 12, right: 12,
    backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8,
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
});
