// Connects a screen to a shared resource: loads on mount, refreshes old data
// when the app comes back to the front, and retries after a failure (which also
// covers a restored connection).
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { retryDelay, type Resource, type ResourceState } from './resource';

export function useResource<T>(resource: Resource<T>): ResourceState<T> {
    const state = useSyncExternalStore(resource.subscribe, resource.get, resource.get);
    const failures = useRef(0);

    useEffect(() => {
        resource.refresh();
        const sub = AppState.addEventListener('change', s => { if (s === 'active') resource.refresh(); });
        return () => sub.remove();
    }, [resource]);

    useEffect(() => {
        if (state.loading) return;
        if (!state.error) { failures.current = 0; return; }
        failures.current += 1;
        const timer = setTimeout(() => { resource.refresh(true); }, retryDelay(failures.current));
        return () => clearTimeout(timer);
    }, [resource, state.loading, state.error]);

    return state;
}
