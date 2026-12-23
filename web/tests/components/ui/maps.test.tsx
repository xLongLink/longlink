// @vitest-environment happy-dom
import { jest } from 'bun:test';

import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import * as React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import cantons from '@/platform/routes/docs/sdk/views/switzerland.json';
import { RequestContext } from '@/views/capabilities';
import { compileView } from '@/views/compiler';
import { responseSchema } from '@/views/protocol';

import analyticsFixture from '../../../../sdk/python/longlink/.static/new/src/assets/analytics.json';
import atlas from '../../../../sdk/python/longlink/.static/new/src/assets/world.json';
import modelSource from '../../../../sdk/python/longlink/.static/new/src/views/models.jsx?raw';
import { withMounted } from '../../render';
import { Engine, engines, type Source } from './map-engine';

// Replace only the WebGL engine; mapcn's layer lifecycle and the application selection remain real.
jest.mock('maplibre-gl', () => ({ AttributionControl: jest.fn(), getWorkerUrl: () => 'bundled-worker', Map: Engine }));

beforeEach(() => {
    engines.maps.length = 0;
    engines.failNext = false;
});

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

async function countryPanel(output: HTMLElement) {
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
    return { map, next, east, card, user: userEvent.setup() };
}

type Panel = Awaited<ReturnType<typeof countryPanel>>;

async function hoverCountry({ map, east, card, user }: Panel) {
    expect(map.getCenter()).toEqual({ lng: -10, lat: 10 });
    await act(async () => user.hover(east));
    expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('#2 East');
    expect(east.getAttribute('aria-pressed')).toBe('true');
    expect(opacity(map, 'east')).toBeGreaterThan(opacity(map, '12'));
    expect(map.getCenter()).toEqual({ lng: 30, lat: 10 });
}

async function selectCountry({ map, next, card, user }: Panel) {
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
}

async function failMap({ map, card, east, user }: Panel) {
    await act(async () => map.fire('error'));
    expect(card.querySelector('[role="alert"]')?.textContent).toContain('Unable to load map');
    expect(map.removed).toBe(true);
    expect(east.getAttribute('aria-pressed')).toBe('true');
    const retry = [...card.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
    if (!retry) throw new Error('Expected map recovery');
    engines.failNext = true;
    await act(async () => user.click(retry));
    await vi.waitFor(() => expect(card.querySelector('[role="alert"]')?.textContent).toContain('Unable to load map'));
    expect(east.getAttribute('aria-pressed')).toBe('true');
}

async function retryMap({ card, user }: Panel) {
    const retryInitialization = [...card.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
    if (!retryInitialization) throw new Error('Expected WebGL initialization recovery');
    await act(async () => user.click(retryInitialization));
    const recovered = await loadMap();
    expect(recovered.getCenter()).toEqual({ lng: 30, lat: 10 });
    expect(opacity(recovered, 'east')).toBeGreaterThan(opacity(recovered, '12'));
    expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('#2 East');
}

it('coordinates the composed starter country panel and recovers its map without losing selection', async () => {
    const metrics = { messages: 1200, people: 23, model: 'Sample' };
    const analytics = {
        ...analyticsFixture,
        countries: [
            { id: '12', name: 'West', flag: '🇺🇸', share: 60, center: [-10, 10], zoom: 2, ...metrics },
            { id: 'east', name: 'East', flag: '🇯🇵', share: 40, center: [30, 10], zoom: 2, ...metrics }
        ]
    };
    const Models = await compileView(modelSource);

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
            const panel = await countryPanel(output);
            await hoverCountry(panel);
            await selectCountry(panel);
            await failMap(panel);
            await retryMap(panel);
        }
    );
});

const coordinate = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).rest(z.number());
const ringSchema = z.array(coordinate).min(4);
const polygonCoordinates = z.array(ringSchema).min(1);
const geometrySchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('Polygon'), coordinates: polygonCoordinates }),
    z.object({ type: z.literal('MultiPolygon'), coordinates: polygonCoordinates.array().min(1) })
]);

it.each([atlas, cantons])(
    'keeps bundled map boundaries closed without stretching across the date line (%#)',
    (collection) => {
        expect(collection.type).toBe('FeatureCollection');
        expect(collection.features.length).toBeGreaterThan(0);

        // Planar renderers require date-line splits; only a pole connector can span the world.
        for (const feature of collection.features) {
            expect(feature.type).toBe('Feature');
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
    }
);

function assertLongitudeSteps(ring: number[][], name: string) {
    for (let index = 1; index < ring.length; index += 1) {
        const previous = ring[index - 1];
        const current = ring[index];
        if (previous[1] !== -90 || current[1] !== -90) {
            expect(Math.abs(current[0] - previous[0]), name).toBeLessThanOrEqual(180);
        }
    }
}
