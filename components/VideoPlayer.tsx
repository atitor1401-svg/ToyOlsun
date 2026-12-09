import React from 'react';
import { Platform } from 'react-native';
import { getPlaybackUrl } from '@/lib/videoUpload';
import VideoHero from './VideoHero';

// Native module guard: the CURRENTLY installed dev client may not include
// expo-video yet (it ships in the next build). The require can succeed (JS is
// bundled) while the native part is missing, which throws at render — so we
// also wrap the player in an error boundary and fall back to the poster.
let VideoMod: any = null;
try { VideoMod = require('expo-video'); } catch (_e) { VideoMod = null; }

// Exists only while a video is being watched; unmounting releases the player.
function NativePlayer({ source, style, onError }: { source: string; style?: any; onError: () => void }) {
  // useCaching keeps the file on the phone, so watching again does not download it again.
  // Android: play() is called once the player is mounted (as in 1.2.1) and not inside the
  // setup callback, which ended the video at once on Samsung/Huawei. (Restored from 1.2.3, 7dda8ce.)
  const android = Platform.OS === 'android';
  const player = VideoMod.useVideoPlayer({ uri: source, useCaching: true }, (p: any) => {
    p.loop = false;
    p.audioMixingMode = 'doNotMix';
    if (!android) p.play();
  });
  React.useEffect(() => {
    if (!android) return;
    try { player.play(); } catch (_e) { /* ignore */ }
  }, [android, player]);
  React.useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }: { status: string }) => {
      if (status === 'error') onError();
    });
    return () => sub.remove();
  }, [player, onError]);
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
  componentDidCatch(error: unknown) { console.warn('Video player unavailable:', error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

type State = { kind: 'poster' } | { kind: 'loading' } | { kind: 'playing'; url: string } | { kind: 'error' };

/** The cover is shown first; the player is created only after "play" is pressed. */
export default function VideoPlayer({
  videoId, poster, width, active = true,
}: { videoId?: string; poster?: string; width: number; active?: boolean }) {
  const [state, setState] = React.useState<State>({ kind: 'poster' });
  const attempt = React.useRef(0);

  // Swiped away: back to the cover, which stops and releases the player.
  const [wasActive, setWasActive] = React.useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setState({ kind: 'poster' });
  }
  React.useEffect(() => { if (!active) attempt.current++; }, [active]);
  React.useEffect(() => () => { attempt.current++; }, []);

  const fail = React.useCallback(() => setState({ kind: 'error' }), []);

  const play = async () => {
    if (!videoId || state.kind === 'loading') return;
    const mine = ++attempt.current;
    setState({ kind: 'loading' });
    try {
      const url = await getPlaybackUrl(videoId);
      if (mine === attempt.current) setState({ kind: 'playing', url });
    } catch (e) {
      console.warn('Video not available:', e);
      if (mine === attempt.current) fail();
    }
  };

  const cover = (
    <VideoHero poster={poster} width={width} onPress={play} busy={state.kind === 'loading'} failed={state.kind === 'error'} />
  );
  // No native module in this build → the cover only.
  if (!VideoMod?.VideoView || state.kind !== 'playing') return cover;
  return (
    <PlayerBoundary fallback={cover}>
      <NativePlayer source={state.url} onError={fail} style={{ width, aspectRatio: 4 / 5, borderRadius: 12, backgroundColor: '#000' }} />
    </PlayerBoundary>
  );
}
