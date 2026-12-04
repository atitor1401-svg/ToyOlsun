// Runs the callback every time the app returns to the front.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

export function useOnForeground(callback: () => void) {
    const latest = useRef(callback);
    useEffect(() => { latest.current = callback; });
    useEffect(() => {
        const sub = AppState.addEventListener('change', s => { if (s === 'active') latest.current(); });
        return () => sub.remove();
    }, []);
}
