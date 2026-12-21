import { vi } from 'vitest';
import type { FeatureCollection, Polygon } from 'geojson';

interface Layer {
    id: string;
    type: string;
    source: string;
    paint: Record<string, unknown>;
}
export interface Source {
    data: FeatureCollection<Polygon, { name: string }>;
    setData: (data: FeatureCollection<Polygon, { name: string }>) => Promise<void>;
}
type Listener = (event?: unknown) => void;
export const engines = { maps: [] as Engine[], failNext: false };

export class Engine {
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
