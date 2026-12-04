// A tiny shared store for server data (no React, no Supabase), unit-tested.
// - Old data stays on screen while new data loads and when loading fails.
// - An older answer never overwrites a newer one.
// - Data older than `staleMs` (or invalidated) is loaded again.

export interface ResourceState<T> {
    data: T | undefined;
    error: unknown;
    loading: boolean;
    updatedAt: number; // 0 = never, or invalidated
}

export interface Resource<T> {
    get: () => ResourceState<T>;
    subscribe: (listener: () => void) => () => void;
    /** Loads if the data is stale; with force, loads even if a load is running. */
    refresh: (force?: boolean) => Promise<void>;
    /** Marks the data old and reloads it if somebody is looking. */
    invalidate: () => void;
    /** Changes the data in place (e.g. one fresh item). */
    patch: (change: (data: T) => T) => void;
}

export function createResource<T>(load: () => Promise<T>, staleMs: number, now: () => number = Date.now): Resource<T> {
    let state: ResourceState<T> = { data: undefined, error: null, loading: false, updatedAt: 0 };
    let latest = 0; // number of the newest request
    let running: Promise<void> | null = null;
    const listeners = new Set<() => void>();

    const set = (next: Partial<ResourceState<T>>) => {
        state = { ...state, ...next };
        listeners.forEach(l => l());
    };

    const refresh = (force = false): Promise<void> => {
        if (!force) {
            if (running) return running;
            if (state.data !== undefined && !state.error && state.updatedAt && now() - state.updatedAt < staleMs) return Promise.resolve();
        }
        const mine = ++latest;
        set({ loading: true });
        const request: Promise<void> = load().then(
            data => { if (mine === latest) set({ data, error: null, loading: false, updatedAt: now() }); },
            error => { if (mine === latest) set({ error: error ?? new Error('load_failed'), loading: false }); },
        ).finally(() => { if (mine === latest) running = null; });
        running = request;
        return request;
    };

    return {
        get: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        refresh,
        invalidate() {
            set({ updatedAt: 0 });
            if (listeners.size) refresh(true);
        },
        patch(change) {
            if (state.data !== undefined) set({ data: change(state.data) });
        },
    };
}

/** Pause before the next automatic attempt after `failures` failures. */
export const retryDelay = (failures: number) => Math.min(30000, 3000 * 2 ** Math.max(0, failures - 1));
