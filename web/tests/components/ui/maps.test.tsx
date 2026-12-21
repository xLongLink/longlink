import { z } from 'zod';
// @vitest-environment happy-dom
import { act } from 'react';
import * as React from 'react';
import { jest } from 'bun:test';
import { withMounted } from '../../render';
import { compileView } from '@/views/compiler';
import { responseSchema } from '@/views/protocol';
import userEvent from '@testing-library/user-event';
import { it, expect, vi, beforeEach } from 'vitest';
import { RequestContext } from '@/views/capabilities';
import type { FeatureCollection, Polygon } from 'geojson';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import atlas from '../../../../sdk/python/longlink/.static/new/src/assets/world.json';
import modelSource from '../../../../sdk/python/longlink/.static/new/src/views/models.jsx?raw';
import analyticsFixture from '../../../../sdk/python/longlink/.static/new/src/assets/analytics.json';

interface Layer {
    id: string;
    type: string;
    source: string;
    paint: Record<string, unknown>;
}
interface Source {
    data: FeatureCollection<Polygon, { name: string }>;
    setData: (data: FeatureCollection<Polygon, { name: string }>) => Promise<void>;
}
type Listener = (event?: unknown) => void;
interface Engine {
    removed: boolean;
    styles: unknown[];
    layers: Map<string, Layer>;
    sources: Map<string, Source>;
    listeners: Map<string, Set<Listener>>;
    getCenter: () => { lng: number; lat: number };
    fire: (event: string, layer?: string, value?: unknown) => void;
}

const engines = vi.hoisted(() => ({ maps: [] as Engine[], failNext: false }));

// Replace only the WebGL engine; mapcn's layer lifecycle and the application selection remain real.
jest.mock('maplibre-gl', () => ({
    AttributionControl: jest.fn(),
    getWorkerUrl: () => 'bundled-worker',
    Map: class implements Engine {
        public painter = {};
        public removed = false;
        public styles: unknown[];
        public layers = new Map<string, Layer>();
        public sources = new Map<string, Source>();
        public listeners = new Map<string, Set<Listener>>();
        public canvas = document.createElement('canvas');
        public center: [number, number];
        public zoom: number;

        public constructor(options: { center: [number, number]; zoom: number; style: unknown }) {
            if (engines.failNext) {
                engines.failNext = false;
                throw new Error('WebGL initialization failed');
            }
            this.center = options.center;
            this.zoom = options.zoom;
            this.styles = [options.style];
            engines.maps.push(this);
        }
        public on(event: string, layer: string | Listener, handler?: Listener) {
            const key = typeof layer === 'string' ? `${event}:${layer}` : event;
            const listener = typeof layer === 'string' ? handler : layer;
            if (!listener) throw new Error('Expected map listener');
            const listeners = this.listeners.get(key) ?? new Set<Listener>();
            listeners.add(listener);
            this.listeners.set(key, listeners);
            return this;
        }
        public off(event: string, layer: string | Listener, handler?: Listener) {
            const key = typeof layer === 'string' ? `${event}:${layer}` : event;
            const listener = typeof layer === 'string' ? handler : layer;
            if (listener) this.listeners.get(key)?.delete(listener);
            return this;
        }
        public fire(event: string, layer?: string, value?: unknown) {
            const key = layer === undefined || layer === '' ? event : `${event}:${layer}`;
            for (const listener of this.listeners.get(key) ?? []) listener(value);
        }
        public addSource(id: string, options: { data: Source['data'] }) {
            const source: Source = {
                data: options.data,
                setData: async (data) => {
                    source.data = data;
                }
            };
            this.sources.set(id, source);
        }
        public getSource(id: string) {
            return this.sources.get(id);
        }
        public removeSource(id: string) {
            this.sources.delete(id);
        }
        public addLayer(layer: Layer) {
            this.layers.set(layer.id, layer);
        }
        public getLayer(id: string) {
            return this.layers.get(id);
        }
        public removeLayer(id: string) {
            this.layers.delete(id);
        }
        public setPaintProperty(id: string, name: string, value: unknown) {
            const layer = this.layers.get(id);
            if (!layer) throw new Error('Expected live map layer');
            layer.paint[name] = value;
        }
        public getCenter() {
            return { lng: this.center[0], lat: this.center[1] };
        }
        public getZoom() {
            return this.zoom;
        }
        public getCanvas() {
            return this.canvas;
        }
        public easeTo(options: { center: [number, number]; zoom: number }) {
            this.center = options.center;
            this.zoom = options.zoom;
        }
        public stop = vi.fn<() => void>();
        public addControl = vi.fn<() => void>();
        public setProjection = vi.fn<() => void>();
        public setStyle(style: unknown) {
            this.styles.push(style);
            this.fire('style.load');
        }
        public remove() {
            this.removed = true;
            this.layers.clear();
            this.sources.clear();
            this.listeners.clear();
        }
    }
}));

beforeEach(() => {
    engines.maps.length = 0;
    engines.failNext = false;
});

const countries = [
    { id: '12', name: 'West', flag: '🇺🇸', share: 60, center: [-10, 10], zoom: 2 },
    { id: 'east', name: 'East', flag: '🇯🇵', share: 40, center: [30, 10], zoom: 2 }
];
const geography: Source['data'] = {
    type: 'FeatureCollection',
    features: [
        {
            type: 'Feature',
            id: 12,
            properties: { name: 'West' },
            geometry: {
                type: 'Polygon',
                coordinates: [
                    [
                        [-20, 0],
                        [-20, 20],
                        [0, 20],
                        [0, 0],
                        [-20, 0]
                    ]
                ]
            }
        },
        {
            type: 'Feature',
            id: 'east',
            properties: { name: 'East' },
            geometry: {
                type: 'Polygon',
                coordinates: [
                    [
                        [20, 0],
                        [20, 20],
                        [40, 20],
                        [40, 0],
                        [20, 0]
                    ]
                ]
            }
        },
        {
            type: 'Feature',
            id: 'other',
            properties: { name: 'Other' },
            geometry: {
                type: 'Polygon',
                coordinates: [
                    [
                        [40, 0],
                        [40, 20],
                        [60, 20],
                        [60, 0],
                        [40, 0]
                    ]
                ]
            }
        }
    ]
};

/** Completes the engine load while retaining the real mapcn effects. */
async function loadMap() {
    await vi.waitFor(() => expect(engines.maps.some((map) => !map.removed)).toBe(true));
    const map = engines.maps.find((candidate) => !candidate.removed);
    if (!map) throw new Error('Expected live map');
    await act(async () => {
        map.fire('load');
        map.fire('style.load');
    });
    return map;
}

/** Finds the actual interactive layer installed by mapcn. */
function selectionLayer(map: Engine) {
    const layer = [...map.layers.values()].find((candidate) => map.listeners.has(`click:${candidate.id}`));
    if (!layer) throw new Error('Expected interactive country layer');
    return layer;
}

/** Evaluates the installed highlight paint through MapLibre's expression implementation. */
function opacity(map: Engine, id: string) {
    const expression = createExpression(selectionLayer(map).paint['fill-opacity'], 'fill-opacity');
    if (expression.result !== 'success') throw new Error('Invalid country highlight expression');
    const value: unknown = expression.value.evaluate({ zoom: 2 }, { type: 'Polygon', id, properties: {} });
    if (typeof value !== 'number') throw new Error('Expected numeric country opacity');
    return value;
}

it('coordinates the composed starter country panel and recovers its map without losing selection', async () => {
    const analytics = {
        ...analyticsFixture,
        countries: countries.map((country) => ({ ...country, messages: 1200, people: 23, model: 'Sample' }))
    };
    const Models = compileView(modelSource);
    const user = userEvent.setup();

    await withMounted(
        <RequestContext
            value={async (path) => {
                if (path === '/assets/analytics.json') return responseSchema.parse(analytics);
                if (path === '/assets/world.json') return responseSchema.parse(geography);
                throw new Error(`Unexpected request: ${path}`);
            }}
        >
            <React.Suspense>
                <Models params={{}} />
            </React.Suspense>
        </RequestContext>,
        async (output) => {
            await vi.waitFor(() => expect(output.textContent).toContain('Top countries this month'));
            const card = [...output.querySelectorAll('[data-slot="card"]')].find(
                (candidate) => candidate.querySelector('h2')?.textContent === 'Top countries this month'
            );
            const east = [...(card?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]') ?? [])].find((button) =>
                button.textContent?.includes('East')
            );
            const next = card?.querySelector<HTMLButtonElement>('[aria-label="Next country"]');
            if (!card || !east || !next) throw new Error('Expected the composed country panel');
            const map = await loadMap();

            expect(map.getCenter()).toEqual({ lng: -10, lat: 10 });
            await act(async () => user.hover(east));
            expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('#2 East');
            expect(east.getAttribute('aria-pressed')).toBe('true');
            expect(opacity(map, 'east')).toBeGreaterThan(opacity(map, '12'));
            expect(map.getCenter()).toEqual({ lng: 30, lat: 10 });

            await act(async () => {
                next.focus();
                await user.keyboard('{Enter}');
            });
            expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('#1 West');
            const layer = selectionLayer(map);
            const feature = map.sources.get(layer.source)?.data.features.find((candidate) => candidate.id === 'east');
            if (!feature) throw new Error('Expected the selectable East boundary');
            await act(async () => map.fire('click', layer.id, { features: [feature], lngLat: { lng: 30, lat: 10 } }));
            expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('#2 East');

            await act(async () => map.fire('error'));
            expect(card.querySelector('[role="alert"]')?.textContent).toContain('Unable to load map');
            expect(map.removed).toBe(true);
            expect(east.getAttribute('aria-pressed')).toBe('true');
            const retry = [...card.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
            if (!retry) throw new Error('Expected map recovery');
            engines.failNext = true;
            await act(async () => user.click(retry));
            await vi.waitFor(() =>
                expect(card.querySelector('[role="alert"]')?.textContent).toContain('Unable to load map')
            );
            expect(east.getAttribute('aria-pressed')).toBe('true');
            const retryInitialization = [...card.querySelectorAll('button')].find(
                (button) => button.textContent === 'Retry'
            );
            if (!retryInitialization) throw new Error('Expected WebGL initialization recovery');
            await act(async () => user.click(retryInitialization));
            const recovered = await loadMap();
            expect(recovered.getCenter()).toEqual({ lng: 30, lat: 10 });
            expect(opacity(recovered, 'east')).toBeGreaterThan(opacity(recovered, '12'));
            expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('#2 East');
        }
    );
});

it('keeps bundled country boundaries from stretching across the map at the date line', () => {
    const ringSchema = z.array(z.array(z.number()));
    const polygonCoordinates = z.array(ringSchema);
    const geometrySchema = z.discriminatedUnion('type', [
        z.object({ type: z.literal('Polygon'), coordinates: polygonCoordinates }),
        z.object({ type: z.literal('MultiPolygon'), coordinates: polygonCoordinates.array() })
    ]);
    expect(atlas.features.length).toBeGreaterThan(0);

    // Planar renderers require date-line splits; only a pole connector can span the world.
    for (const feature of atlas.features) {
        const geometry = geometrySchema.parse(feature.geometry);
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        for (const polygon of polygons) {
            for (const ring of polygon) {
                expect(new Set(ring.map((point) => `${point[0]},${point[1]}`)).size).toBeGreaterThanOrEqual(3);
                expect(ring[0]).toEqual(ring.at(-1));
                assertLongitudeSteps(ring, feature.properties.name);
            }
        }
    }
});

function assertLongitudeSteps(ring: number[][], name: string) {
    for (let index = 1; index < ring.length; index += 1) {
        const previous = ring[index - 1];
        const current = ring[index];
        if (previous[1] !== -90 || current[1] !== -90) {
            expect(Math.abs(current[0] - previous[0]), name).toBeLessThanOrEqual(180);
        }
    }
}
