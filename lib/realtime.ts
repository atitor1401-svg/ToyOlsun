// A live subscription that repairs itself: a failed or closed channel is made
// again (with growing pauses), and after every reconnect and every return to
// the app the caller reloads what it may have missed.
import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { retryDelay } from './resource';

// supabase.channel(name) returns the SAME channel when a name is reused, so
// every channel gets its own.
let sequence = 0;

export function liveChannel(base: string, attach: (channel: RealtimeChannel) => RealtimeChannel, resync: () => void): () => void {
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let joinedBefore = false;
    let failures = 0;

    const open = () => {
        timer = null;
        if (disposed) return;
        const mine: RealtimeChannel = attach(supabase.channel(`${base}:${++sequence}:${Date.now()}`));
        channel = mine;
        mine.subscribe(status => {
            if (disposed || channel !== mine) return;
            if (status === 'SUBSCRIBED') {
                failures = 0;
                if (joinedBefore) resync();
                joinedBefore = true;
            } else if (!timer) {
                // CHANNEL_ERROR, TIMED_OUT or CLOSED
                channel = null;
                supabase.removeChannel(mine);
                timer = setTimeout(open, retryDelay(++failures));
            }
        });
    };
    open();
    const appState = AppState.addEventListener('change', s => { if (s === 'active') resync(); });

    return () => {
        disposed = true;
        if (timer) clearTimeout(timer);
        appState.remove();
        if (channel) supabase.removeChannel(channel);
    };
}
