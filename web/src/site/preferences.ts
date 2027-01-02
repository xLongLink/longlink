import { api } from '@/lib/api';
import { zCurrentUser, zEditorPreferences } from '@/lib/generated/platform-api-v1/zod.gen';

export class Preferences extends EventTarget {
    readonly keys = Object.keys(zEditorPreferences.shape);
    values: Record<string, unknown> = {};
    private readonly pending = new Map<string, unknown>();
    private timer?: number;
    private saving?: Promise<void>;
    private controller = new AbortController();

    constructor(
        private readonly id: string,
        values: Record<string, unknown>
    ) {
        super();
        this.load(values);
        window.addEventListener('online', this.save, { signal: this.controller.signal });
        window.addEventListener('pagehide', this.save, { signal: this.controller.signal });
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
        if (this.controller.signal.aborted) return;
        const parsed = zEditorPreferences.shape[key as keyof typeof zEditorPreferences.shape].safeParse(value);
        if (!parsed.success) return;
        const next = parsed.data ?? undefined;
        if (this.values[key] === next) return;
        this.values[key] = next;
        if (source === 'local') {
            this.pending.set(key, next ?? null);
            window.clearTimeout(this.timer);
            this.timer = window.setTimeout(this.save, 300);
        }
        this.dispatchEvent(new CustomEvent('change', { detail: key }));
    }

    private readonly save = () => {
        void this.flush().catch((error) => console.error('Could not sync editor preferences', error));
    };

    flush(): Promise<void> {
        if (this.saving) return this.saving;
        if (this.controller.signal.aborted || !this.pending.size) return Promise.resolve();
        this.saving = this.drain();
        return this.saving;
    }

    private async drain() {
        try {
            while (this.pending.size && !this.controller.signal.aborted) {
                window.clearTimeout(this.timer);
                const changes = Object.fromEntries(this.pending);
                await this.persist(changes);
                for (const [key, value] of Object.entries(changes)) {
                    if (this.pending.get(key) === value) this.pending.delete(key);
                }
            }
        } finally {
            this.saving = undefined;
        }
    }

    private async persist(preferences: Record<string, unknown>) {
        const response = await api('/api/v1/me', 'PATCH', { preferences }, this.controller.signal);
        const updated = zCurrentUser.parse(await response.json());
        if (updated.id !== this.id) throw new Error('Unexpected account');
    }

    dispose() {
        window.clearTimeout(this.timer);
        this.controller.abort();
    }
}
