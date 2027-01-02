import { api } from '@/lib/api';
import { zCurrentUser, zEditorPreferences } from '@/lib/generated/platform-api-v1/zod.gen';

export class Preferences extends EventTarget {
    readonly keys = Object.keys(zEditorPreferences.shape);
    values: Record<string, unknown> = {};
    private pending: Record<string, unknown> = {};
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
            if (Object.hasOwn(this.pending, key) || this.saving) continue;
            const parsed = zEditorPreferences.shape[key as keyof typeof zEditorPreferences.shape].safeParse(
                values[key]
            );
            if (parsed.success) this.values[key] = parsed.data ?? undefined;
        }
    }

    change(key: string, value: unknown) {
        if (!this.keys.includes(key) || this.controller.signal.aborted || this.values[key] === value) return;
        const patch = zEditorPreferences.safeParse({ [key]: value ?? null });
        if (!patch.success) return;
        this.values[key] = value;
        this.dispatchEvent(new CustomEvent('change', { detail: key }));
        Object.assign(this.pending, patch.data);
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(this.save, 300);
    }

    private readonly save = () => {
        void this.flush().catch((error) => console.error('Could not sync editor preferences', error));
    };

    async flush(): Promise<void> {
        if (this.saving) await this.saving;
        if (this.controller.signal.aborted || !Object.keys(this.pending).length) return;
        const changes = this.pending;
        this.pending = {};
        this.saving = this.persist(changes);
        try {
            await this.saving;
        } catch (error) {
            this.pending = { ...changes, ...this.pending };
            throw error;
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
