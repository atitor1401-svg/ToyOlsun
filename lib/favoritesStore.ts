// The favourites list as one small store (no React, no Supabase) so its rules
// can be unit-tested.
// - A tap changes the list at once.
// - For a signed-in person the server is told afterwards, one request per
//   service at a time; the latest wish wins.
// - If the server refuses, that service goes back to what the server has.
// - Side effects happen here, never inside a React state update.

export interface FavoritesDeps {
    save: (ids: string[]) => void;                                   // keep on the phone
    send: (userId: string, id: string, on: boolean) => Promise<void>; // throws on failure
    added: (id: string) => void;                                     // statistics, once per add
    failed: (error: unknown) => void;                                // tell the person
}

export function createFavoritesStore(deps: FavoritesDeps) {
    let ids: string[] = [];
    let userId: string | null = null;
    let generation = 0;                          // changes when the person changes
    const onServer = new Map<string, boolean>(); // what the server is known to hold
    const sending = new Set<string>();
    const listeners = new Set<() => void>();

    const publish = (next: string[]) => {
        ids = next;
        listeners.forEach(l => l());
    };

    const withId = (list: string[], id: string, on: boolean) =>
        on ? (list.includes(id) ? list : [id, ...list]) : list.filter(x => x !== id);

    async function push(id: string) {
        if (sending.has(id) || !userId) return;
        const run = generation;
        const who = userId;
        sending.add(id);
        try {
            while (run === generation && ids.includes(id) !== onServer.get(id)) {
                const wanted = ids.includes(id);
                try {
                    await deps.send(who, id, wanted);
                    if (run !== generation) return;
                    onServer.set(id, wanted);
                } catch (error) {
                    if (run !== generation) return;
                    if (ids.includes(id) !== wanted) continue; // changed meanwhile: try the newer wish
                    publish(withId(ids, id, onServer.get(id) === true));
                    deps.save(ids);
                    deps.failed(error);
                }
            }
        } finally {
            if (run === generation) sending.delete(id);
        }
    }

    return {
        get: () => ids,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        /** Another person (or nobody): forget everything about the previous one. */
        setUser(next: string | null) {
            if (next === userId) return;
            userId = next;
            generation++;
            onServer.clear();
            sending.clear();
        },
        /** The list read from the phone or merged with the account. Taps still on
         *  their way to the server are kept. */
        replace(list: string[]) {
            let next = list;
            for (const id of sending) next = withId(next, id, ids.includes(id));
            for (const id of onServer.keys()) if (!sending.has(id)) onServer.delete(id);
            publish(next);
        },
        toggle(id: string) {
            const on = !ids.includes(id);
            if (!onServer.has(id)) onServer.set(id, !on);
            publish(withId(ids, id, on));
            deps.save(ids);
            if (on) deps.added(id);
            return push(id);
        },
    };
}
