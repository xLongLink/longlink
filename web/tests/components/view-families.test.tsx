import { noop } from 'es-toolkit';
import type { Map as MapRef } from 'maplibre-gl';
// @vitest-environment happy-dom
import { act, createContext, createRef, type ReactNode, useContext, useImperativeHandle } from 'react';
import { expect, it, vi } from 'vitest';

import { withMounted } from '../render';

async function deferFamilies() {
    const charts: PromiseWithResolvers<void> = Promise.withResolvers();
    const maps: PromiseWithResolvers<void> = Promise.withResolvers();
    const loaded = { charts: false, maps: false };
    const MapContext = createContext(false);
    const ref = createRef<MapRef>();
    const map = { id: 'map' };

    await vi.doMock('@xlonglink/core/ui/chart-legend', async (original) => {
        loaded.charts = true;
        await charts.promise;
        const module: unknown = await original();
        return module;
    });
    await vi.doMock('@xlonglink/core/ui/map', async () => {
        loaded.maps = true;
        await maps.promise;
        return {
            Map: ({ children, ref: mapRef }: { children: ReactNode; ref: React.Ref<unknown> }) => {
                useImperativeHandle(mapRef, () => map);
                return <MapContext value>{children}</MapContext>;
            },
            MapControls: () => <span>{useContext(MapContext) ? 'Map controls' : 'Missing context'}</span>,
            MapGeoJSON: () => <span>{useContext(MapContext) ? 'Map geography' : 'Missing context'}</span>
        };
    });
    return { charts, maps, loaded, ref, map };
}

it('loads chart and composed map families independently without hiding siblings or losing map context and refs', async () => {
    // Arrange
    const { charts, maps, loaded, ref, map } = await deferFamilies();

    const { ChartLegend, Map, MapControls, MapGeoJSON } = await import('@/views/lazy');
    expect(loaded).toEqual({ charts: false, maps: false });

    // Act
    await withMounted(
        <>
            <button type="button">Sibling</button>
            <ChartLegend series={[{ key: 'orders', label: 'Orders' }]} />
            <Map ref={ref}>
                <MapControls />
                <MapGeoJSON data={{ type: 'FeatureCollection', features: [] }} />
            </Map>
        </>,
        async (output) => {
            // Assert
            expect(output.querySelector('button')?.textContent).toBe('Sibling');
            expect(output.querySelector('[aria-label="Loading chart"]')).not.toBeNull();
            expect(output.querySelector('[aria-label="Loading map"]')).not.toBeNull();
            await vi.waitFor(() => expect(loaded).toEqual({ charts: true, maps: true }));

            await act(async () => {
                charts.resolve();
                await import('@/views/charts');
            });
            expect(output.textContent).toContain('Orders');
            expect(output.querySelector('[aria-label="Loading map"]')).not.toBeNull();

            await act(async () => {
                maps.resolve();
                await import('@/views/maps');
            });
            await vi.waitFor(() => {
                expect(output.textContent).toContain('Map controls');
                expect(output.textContent).toContain('Map geography');
                expect(ref.current).toBe(map);
            });
            expect(output.querySelector('[role="status"]')).toBeNull();
        }
    );
});

it('keeps a failed optional chart dependency local to its region', async () => {
    // Arrange
    vi.resetModules();
    const charts: PromiseWithResolvers<void> = Promise.withResolvers();
    await vi.doMock('@xlonglink/core/ui/chart-legend', async () => {
        await charts.promise;
        throw new Error('Chart chunk unavailable');
    });
    const { ChartLegend } = await import('@/views/lazy');
    const error = vi.spyOn(console, 'error').mockImplementation(noop);

    try {
        await withMounted(
            <>
                <button type="button">Sibling</button>
                <ChartLegend series={[{ key: 'orders' }]} />
            </>,
            async (output) => {
                // Act
                await act(async () => charts.resolve());

                // Assert
                await vi.waitFor(() =>
                    expect(output.querySelector('[role="alert"]')?.textContent).toContain('Unable to load chart')
                );
                expect(output.querySelector('[role="alert"] button')).toBeNull();
                expect(output.querySelector('button')?.textContent).toBe('Sibling');
                expect(output.querySelector('[role="status"]')).toBeNull();
            }
        );
    } finally {
        error.mockRestore();
        vi.doUnmock('@xlonglink/core/ui/chart-legend');
        vi.doUnmock('@xlonglink/core/ui/map');
    }
});

it('recovers a child query render failure after its dependency is corrected and Retry is pressed', async () => {
    // Arrange
    vi.resetModules();
    const { ChartLegend } = await import('@/views/lazy');
    const { QueryErrorResetBoundary, useSuspenseQuery } = await import('@tanstack/react-query');
    let available = false;
    const request = vi.fn(async () => {
        if (!available) throw new Error('Chart data unavailable');
        return 'Recovered chart data';
    });
    function ChartData() {
        const { data } = useSuspenseQuery({ queryKey: ['chart-data'], queryFn: request });
        return <span>{data}</span>;
    }
    const error = vi.spyOn(console, 'error').mockImplementation(noop);

    try {
        await withMounted(
            <QueryErrorResetBoundary>
                <button type="button">Sibling</button>
                <ChartLegend
                    data={[{ name: 'Orders', value: 1 }]}
                    nameKey="name"
                    valueKey="value"
                    formatValue={() => <ChartData />}
                />
            </QueryErrorResetBoundary>,
            async (output) => {
                await vi.waitFor(() =>
                    expect(output.querySelector('[role="alert"]')?.textContent).toContain('Unable to load chart')
                );
                const retry = output.querySelector<HTMLButtonElement>('[role="alert"] button');
                if (!retry) throw new Error('Expected local Retry');
                expect(request).toHaveBeenCalledTimes(1);

                // Act
                available = true;
                await act(async () => retry.click());

                // Assert
                await vi.waitFor(() => expect(output.textContent).toContain('Recovered chart data'));
                expect(request).toHaveBeenCalledTimes(2);
                expect(output.querySelector('[role="alert"]')).toBeNull();
                expect(output.querySelector('button')?.textContent).toBe('Sibling');
            }
        );
    } finally {
        error.mockRestore();
    }
});
