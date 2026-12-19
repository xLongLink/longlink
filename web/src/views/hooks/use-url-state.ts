import { UrlStateContext } from '../capabilities';
import { useContext, useEffect, useRef } from 'react';

export function useUrlState(id: string | undefined) {
    const navigation = useContext(UrlStateContext);
    const subscribe = navigation?.subscribe;
    useEffect(() => {
        if (id && subscribe) return subscribe(id);
    }, [id, subscribe]);
    return id ? navigation : null;
}

export function useUrlSelection(id: string | undefined, restore?: (raw: string | null, previousId?: string) => void) {
    const navigation = useUrlState(id);
    const last = useRef<{ id: string; raw: string | null } | null>(null);
    const raw = navigation && id ? new URLSearchParams(navigation.search).get(id) : null;
    const ready = Boolean(id && navigation?.keys.includes(id));

    useEffect(() => {
        if (!id || !ready || !restore) return;
        const previous = last.current;
        if (previous?.id === id && previous.raw === raw) return;
        last.current = { id, raw };
        restore(raw, previous?.id);
    }, [id, ready, raw, restore]);

    if (!navigation || !id) return null;
    return {
        raw,
        select(value: string | null) {
            last.current = { id, raw: value };
            navigation.select(id, value);
        }
    };
}
