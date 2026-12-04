// Opens the right screen for a tapped notification (app open, in background, or
// started by the tap). Waits until the account is known and asks the server
// whether this account may see the item.
import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth/AuthProvider';
import { subscribeToNotificationTaps } from './notifications';
import { parsePushData, routeFor, type Check, type PortalTarget, type PushData, type PushRole } from './pushRoute';

interface Handlers<T> {
    portal: (role: PushRole, target: PortalTarget) => void;
    service: (item: T) => void;
}

async function allowed(check: Check): Promise<boolean> {
    const { data, error } = await supabase.from(check.table).select('id').match(check.match).limit(1);
    if (error) {
        console.warn('Notification target could not be checked:', error.message);
        return false;
    }
    return !!data?.length;
}

export function usePushNavigation<T extends { id: string | number }>(services: T[], handlers: Handlers<T>) {
    const { status, userId, role } = useAuth();
    const [tap, setTap] = useState<(PushData & { nonce: number }) | null>(null);
    const latest = useRef(handlers);
    useEffect(() => { latest.current = handlers; });

    useEffect(() => subscribeToNotificationTaps((data: unknown) => {
        const push = parsePushData(data);
        if (push) setTap({ ...push, nonce: Date.now() });
    }), []);

    useEffect(() => {
        if (!tap || (status !== 'authed' && status !== 'guest')) return;
        if (tap.type === 'service' && services.length === 0) return; // catalogue still loading
        let alive = true;
        const open = async () => {
            const route = routeFor(tap, status === 'authed' ? userId : null, status === 'authed' ? role : null);
            const ok = route?.kind === 'portal' && route.check ? await allowed(route.check) : !!route;
            if (!alive) return;
            setTap(null);
            if (!route || !ok) return;
            if (route.kind === 'service') {
                const item = services.find(s => Number(s.id) === route.id);
                if (item) latest.current.service(item);
            } else {
                latest.current.portal(route.role, { tab: route.tab, conversationId: route.conversationId, nonce: tap.nonce });
            }
        };
        open().catch(e => console.warn('Notification not opened:', e));
        return () => { alive = false; };
    }, [tap, status, userId, role, services]);
}
