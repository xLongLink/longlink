import { ViewMap } from './map';
import type { ReactNode } from 'react';
import { coordinateError } from './data';
import type { MapOptions } from './types';
import * as mapcn from '@/components/mapcn/map';

/** Owns map sizing, provider policy, accessible naming, and region-local recovery. */
export function MapCanvas({
    center = [0, 20],
    zoom = 2,
    controls = true,
    interactive = true,
    blank = false,
    projection = 'mercator',
    viewport,
    onViewportChange,
    empty,
    error,
    children,
    'aria-label': label = 'Map',
    ...props
}: MapOptions & { empty?: boolean; error?: string; children?: ReactNode }) {
    // Reject invalid viewport values before allocating a WebGL context.
    const viewportError =
        coordinateError([center, ...(viewport?.center ? [viewport.center] : [])]) ??
        ([zoom, viewport?.zoom, viewport?.pitch, viewport?.bearing].some(
            (value) => value !== undefined && !Number.isFinite(value)
        )
            ? 'Map viewport values must be finite.'
            : undefined);
    const message = error ?? viewportError;

    return (
        <div
            {...props}
            role="group"
            aria-label={label}
            data-slot="map-root"
            className="relative h-full min-w-0 w-full overflow-hidden"
        >
            {message || empty ? (
                <div
                    role={message ? 'alert' : 'status'}
                    className="flex h-full items-center justify-center text-sm text-muted-foreground"
                >
                    {message ?? 'No map data'}
                </div>
            ) : (
                <ViewMap
                    center={center}
                    zoom={zoom}
                    interactive={interactive}
                    blank={blank}
                    projection={{ type: projection }}
                    viewport={viewport}
                    onViewportChange={onViewportChange}
                    transformRequest={(url) => ({ url, credentials: 'same-origin' })}
                >
                    {controls && interactive && (
                        <mapcn.MapControls {...(typeof controls === 'object' ? controls : {})} />
                    )}
                    {children}
                </ViewMap>
            )}
        </div>
    );
}
