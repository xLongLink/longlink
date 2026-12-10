import { useEffect } from 'react';
import type { RefAttributes } from 'react';
import * as mapcn from '@/components/mapcn/map';
import { Empty } from '@/components/longlink/display/empty';
import type { PublicComponent, PublicProps } from '../props';
import { Button } from '@/components/longlink/action/button';
import { ErrorBoundary, useErrorBoundary } from 'react-error-boundary';

export const MapGeoJSON: PublicComponent<typeof mapcn.MapGeoJSON> = mapcn.MapGeoJSON;
export const MapControls: PublicComponent<typeof mapcn.MapControls> = mapcn.MapControls;

function MapStatus() {
    const { map, isLoaded } = mapcn.useMap();
    const { showBoundary } = useErrorBoundary();

    useEffect(() => {
        if (!map) return;
        const fail = () => showBoundary(new Error('Map resources could not be loaded.'));
        map.on('error', fail);
        return () => {
            map.off('error', fail);
        };
    }, [map, showBoundary]);

    return isLoaded ? null : (
        <span role="status" className="sr-only">
            Loading map
        </span>
    );
}

/** Keeps initialization and resource failures local to the composed map region. */
export function ViewMap({
    children,
    ...props
}: PublicProps<Omit<mapcn.MapProps, 'theme'> & RefAttributes<mapcn.MapRef>>) {
    return (
        <ErrorBoundary
            fallbackRender={({ resetErrorBoundary }) => (
                <div role="alert" className="flex h-full min-w-0 flex-1 items-center justify-center">
                    <Empty title="Unable to load map">
                        <Button type="button" size="sm" variant="outline" onClick={resetErrorBoundary}>
                            Retry
                        </Button>
                    </Empty>
                </div>
            )}
        >
            <mapcn.Map {...props} theme={undefined}>
                <MapStatus />
                {children}
            </mapcn.Map>
        </ErrorBoundary>
    );
}
