import { DashboardLoading } from '@xlonglink/core/layouts';
import { useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { AppearanceContext } from '@/components/appearance';
import { PageError } from '@/components/ui/utils';
import { useApiError } from '@/lib/errors';
import * as host from '@/views/host';
import type { ViewRuntime } from '@/views/manifest';
import { MENU_HASH_MAX_LENGTH } from '@/views/protocol';

import type { ViewKernel } from './assets';
import { urlState } from './commands';
import { type BootstrapState, startSession, type ViewContext } from './sandbox';
import { useModalFrame } from './use-modal-frame';

interface JsxViewProps {
    source: string;
    params: Record<string, string>;
    requestBaseUrl: string;
    navigationBaseUrl: string;
    runtime: ViewRuntime;
    kernel: ViewKernel;
}

function useViewContext() {
    const { theme } = useContext(AppearanceContext);
    const location = useLocation();
    const context = useRef<ViewContext>({ appearance: { theme }, location, connection: null });

    useEffect(() => {
        context.current.location = location;
        const { connection } = context.current;
        if (!connection) return;
        connection.port.postMessage({
            type: 'menu',
            hash: location.hash.length <= MENU_HASH_MAX_LENGTH ? location.hash : ''
        });
        connection.port.postMessage(urlState(location.search, connection.urlKeys));
    }, [location]);

    // Update the mounted View without replacing its document or losing authored state.
    useEffect(() => {
        const appearance = { theme };
        context.current.appearance = appearance;
        context.current.connection?.port.postMessage({ type: 'appearance', appearance });
    }, [theme]);

    return context;
}

function useSandbox({ source, params, requestBaseUrl, navigationBaseUrl, runtime, kernel }: JsxViewProps) {
    const context = useViewContext();
    const navigate = useNavigate();
    const reportError = useApiError();
    const [height, setHeight] = useState(1);
    const [modalOpen, setModalOpen] = useState(false);
    const frame = useModalFrame(modalOpen, context);
    const [bootstrapState, setBootstrapState] = useState<BootstrapState>({ status: 'preparing' });
    const parameters = JSON.stringify(params);

    useEffect(
        () =>
            startSession({
                source,
                parameters,
                requestBaseUrl,
                navigationBaseUrl,
                runtime,
                kernel,
                context: context.current,
                navigate,
                frame,
                reportError,
                setHeight,
                setModalOpen,
                setBootstrapState
            }),
        [source, parameters, requestBaseUrl, navigationBaseUrl, navigate, reportError, kernel, runtime, frame, context]
    );

    return { frame, height, modalOpen, bootstrapState };
}

/** Renders Solution code only in a credential-free, opaque-origin sandbox. */
export function JsxView(props: JsxViewProps) {
    const { frame, height, modalOpen, bootstrapState } = useSandbox(props);
    if (bootstrapState.status === 'failed')
        return <PageError title="Unable to load this View" description={host.STARTUP_FAILURES[bootstrapState.stage]} />;

    // Keep document preparation visible before mounting the sandbox.
    if (bootstrapState.status === 'preparing') return <DashboardLoading label="Preparing View" />;

    return (
        <div className="relative flex grow flex-col" style={{ height }}>
            <iframe
                ref={frame}
                title="Solution View"
                // Open native links without passing sandbox restrictions to their destinations; the View stays isolated.
                sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                srcDoc={bootstrapState.document}
                popover={modalOpen ? 'manual' : undefined}
                className={
                    modalOpen
                        ? 'fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent p-0'
                        : 'block h-full w-full flex-1 shrink-0 border-0 bg-transparent'
                }
            />
        </div>
    );
}
