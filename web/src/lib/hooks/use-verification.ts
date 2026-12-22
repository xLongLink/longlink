import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useErrorBoundary } from 'react-error-boundary';
import { useLocation } from 'react-router';

import { ApiError } from '@/lib/api';

export interface VerificationRequest {
    signal: AbortSignal;
    token: string;
}

/** Captures emailed credentials and owns their exchange, consumption, and cancellation. */
export function useVerification<T>(storageKey: string, verify: (request: VerificationRequest) => Promise<T>) {
    const token = useVerificationToken(storageKey);
    const controller = useRef<AbortController | null>(null);
    const [verification, setVerification] = useState<{ status: 'verified'; data: T } | { status: 'error' } | null>(
        null
    );
    const { showBoundary } = useErrorBoundary();

    /** Replaces the active credential exchange with a cancellable request. */
    async function startVerification(verificationToken: string) {
        // Abort the previous attempt before publishing the replacement signal.
        controller.current?.abort();
        const nextController = new AbortController();
        controller.current = nextController;
        setVerification(null);

        try {
            const outcome = await exchange(verify, { signal: nextController.signal, token: verificationToken });
            if (nextController.signal.aborted) return;
            sessionStorage.removeItem(storageKey);
            setVerification(outcome);
        } catch (error) {
            if (!nextController.signal.aborted) showBoundary(error);
        }
    }

    const startInitialVerification = useEffectEvent(startVerification);

    // Exchange the current token and cancel work on cleanup.
    useEffect(() => {
        // oxlint-disable-next-line react/set-state-in-effect -- Starting a server credential exchange must clear the previous admission result.
        void startInitialVerification(token);

        return () => controller.current?.abort();
    }, [token]);

    return { verification, startVerification };
}

function useVerificationToken(storageKey: string) {
    const location = useLocation();
    const fragmentToken = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
    const token = useMemo(
        () => fragmentToken || (sessionStorage.getItem(storageKey) ?? ''),
        [fragmentToken, storageKey]
    );

    useLayoutEffect(() => {
        if (fragmentToken !== '') {
            sessionStorage.setItem(storageKey, fragmentToken);
            window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`);
        }
    }, [fragmentToken, location.pathname, location.search, storageKey]);

    return token;
}

async function exchange<T>(verify: (request: VerificationRequest) => Promise<T>, request: VerificationRequest) {
    try {
        const data = await verify(request);
        return { status: 'verified', data } as const;
    } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 400) throw error;
        return { status: 'error' } as const;
    }
}
