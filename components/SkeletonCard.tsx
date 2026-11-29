import React from 'react';
import { View, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withRepeat, withTiming, Easing } from 'react-native-reanimated';

/** Shimmering placeholder shown while the catalog loads. */
export default function SkeletonCard() {
  const o = useSharedValue(0.5);
  React.useEffect(() => {
    o.value = withRepeat(withTiming(1, { duration: 850, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [o]);
  const pulse = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <View style={styles.card}>
      <Reanimated.View style={[styles.img, pulse]} />
      <View style={styles.body}>
        <Reanimated.View style={[styles.line, { width: '65%' }, pulse]} />
        <Reanimated.View style={[styles.line, { width: '40%', height: 12 }, pulse]} />
        <Reanimated.View style={[styles.btn, pulse]} />
      </View>
    </View>
  );
}

const G = '#ECE8E2';
const styles = StyleSheet.create({
  card: { backgroundColor: '#FFF', borderRadius: 20, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#F2EFEA' },
  img: { width: '100%', aspectRatio: 4 / 5, backgroundColor: G },
  body: { padding: 14, gap: 10 },
  line: { height: 15, borderRadius: 8, backgroundColor: G },
  btn: { height: 42, borderRadius: 12, backgroundColor: G, marginTop: 6 },
});
