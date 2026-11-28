import React from 'react';
import VideoHero from './VideoHero';

// Native module guard: the CURRENTLY installed dev client may not include
// expo-video yet (it ships in the next build). The require can succeed (JS is
// bundled) while the native part is missing, which throws at render — so we
// also wrap the player in an error boundary and fall back to the poster.
let VideoMod: any = null;
try { VideoMod = require('expo-video'); } catch (_e) { VideoMod = null; }

function NativePlayer({ source, style, active }: { source: string; style?: any; active?: boolean }) {
  const player = VideoMod.useVideoPlayer(source, (p: any) => {
    p.loop = false;
    p.audioMixingMode = 'doNotMix';
  });
  // Play only while this slide is active; pause (stop audio) when swiped away.
  React.useEffect(() => {
    try { if (active === false) player.pause(); else player.play(); } catch (_e) { /* ignore */ }
  }, [active, player]);
  return (
    <VideoMod.VideoView
      player={player}
      style={style}
      nativeControls
      allowsFullscreen
      allowsPictureInPicture={false}
      contentFit="contain"
    />
  );
}

class PlayerBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { /* native module not in this build yet */ }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function VideoPlayer({
  source, poster, width, active = true,
}: { source?: string; poster?: string; width: number; active?: boolean }) {
  const fallback = <VideoHero poster={poster} width={width} />;
  // No native module in this build, or no playback url yet → show the poster.
  if (!VideoMod?.VideoView || !source) return fallback;
  return (
    <PlayerBoundary fallback={fallback}>
      <NativePlayer
        source={source}
        active={active}
        style={{ width, aspectRatio: 4 / 5, borderRadius: 12, backgroundColor: '#000' }}
      />
    </PlayerBoundary>
  );
}
