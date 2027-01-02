import { api } from '@/lib/api';
import { zCurrentUser, zEditorPreferences } from '@/lib/generated/platform-api-v1/zod.gen';

export class Preferences extends EventTarget {
    readonly keys = Object.keys(zEditorPreferences.shape);
    values: Record<string, unknown> = {};
    private readonly pending = new Map<string, unknown>();
    private timer?: number;
    private saving?: Promise<void>;
    private readonly lifetime = new AbortController();
    private controller = new AbortController();

    constructor(
        private readonly id: string,
        values: Record<string, unknown>
    ) {
        super();
        this.load(values);
        window.addEventListener('online', this.save, { signal: this.lifetime.signal });
        window.addEventListener('pagehide', this.save, { signal: this.lifetime.signal });
    }

    load(values: Record<string, unknown>) {
        for (const key of this.keys) {
            if (!this.pending.has(key)) this.apply(key, values[key], 'remote');
        }
    }

    change(key: string, value: unknown) {
        if (this.keys.includes(key)) this.apply(key, value, 'local');
    }

    private apply(key: string, value: unknown, source: 'local' | 'remote') {
        if (this.lifetime.signal.aborted) return;
        const parsed = zEditorPreferences.shape[key as keyof typeof zEditorPreferences.shape].safeParse(value);
        if (!parsed.success) return;
        const next = parsed.data ?? undefined;
        if (this.values[key] === next) return;
        this.values[key] = next;
        if (source === 'local') {
            this.pending.set(key, next ?? null);
            window.clearTimeout(this.timer);
            if (!this.controller.signal.aborted) this.timer = window.setTimeout(this.save, 300);
        }
        this.dispatchEvent(new CustomEvent('change', { detail: key }));
    }

    private readonly save = () => {
        const { signal } = this.controller;
        void this.flush().catch((error) => {
            if (!signal.aborted) console.error('Could not sync editor preferences', error);
        });
    };

    flush(): Promise<void> {
        if (this.saving) return this.saving;
        if (this.controller.signal.aborted || !this.pending.size) return Promise.resolve();
        this.saving = this.drain(this.controller.signal);
        return this.saving;
    }

    private async drain(signal: AbortSignal) {
        try {
            while (this.pending.size) {
                window.clearTimeout(this.timer);
                const changes = Object.fromEntries(this.pending);
                await this.persist(changes, signal);
                if (signal.aborted) return;
                for (const [key, value] of Object.entries(changes)) {
                    if (this.pending.get(key) === value) this.pending.delete(key);
                }
            }
        } finally {
            if (!signal.aborted) this.saving = undefined;
        }
    }

    private async persist(preferences: Record<string, unknown>, signal: AbortSignal) {
        const request = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
        const response = await api('/api/v1/me', 'PATCH', { preferences }, request, this.id);
        const updated = zCurrentUser.parse(await response.json());
        if (updated.id !== this.id) throw new Error('Unexpected account');
    }

    pause() {
        window.clearTimeout(this.timer);
        this.saving = undefined;
        this.controller.abort();
    }

    resume() {
        if (this.lifetime.signal.aborted || !this.controller.signal.aborted) return;
        this.controller = new AbortController();
        this.save();
    }

    dispose() {
        this.lifetime.abort();
        this.pause();
    }
}
