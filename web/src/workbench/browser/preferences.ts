import { toError } from '@/base/common/errors.js';
import { DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import { ConfigurationTarget, type IConfigurationService } from '@/platform/configuration/common/configuration.js';
import type { ILogService } from '@/platform/log/common/log.js';
import type { Session } from '@/workbench/browser/session.js';

export function syncPreferences(
    preferences: NonNullable<Session['account']['preferences']>,
    configuration: IConfigurationService,
    log: ILogService
) {
    const store = new DisposableStore();
    const writing = new Map<string, unknown>();

    const applyPreference = async (event: Event) => {
        const key: unknown = (event as CustomEvent).detail;
        if (typeof key !== 'string' || !preferences.keys.includes(key) || writing.has(key)) return;

        while (!store.isDisposed) {
            const value = preferences.values[key];
            if (configuration.inspect(key).userLocalValue === value) return;
            writing.set(key, value);
            try {
                await configuration.updateValue(key, value, ConfigurationTarget.USER_LOCAL);
            } catch (error) {
                log.error(toError(error));
            } finally {
                writing.delete(key);
            }
            if (preferences.values[key] === value) return;
        }
    };
    preferences.addEventListener('change', applyPreference);
    store.add(toDisposable(() => preferences.removeEventListener('change', applyPreference)));
    store.add(
        configuration.onDidChangeConfiguration((event) => {
            if (event.source !== ConfigurationTarget.USER) return;
            for (const key of event.affectedKeys) {
                if (!preferences.keys.includes(key)) continue;
                const { userLocalValue, defaultValue } = configuration.inspect(key);
                if (writing.has(key) && writing.get(key) === userLocalValue) continue;
                if (userLocalValue === preferences.values[key]) continue;
                preferences.change(key, userLocalValue === defaultValue ? undefined : userLocalValue);
            }
        })
    );
    return store;
}
