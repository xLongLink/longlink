import { VSBuffer } from '@/base/common/buffer.js';
import { toError } from '@/base/common/errors.js';
import { parse, type ParseError } from '@/base/common/json.js';
import { applyEdits, setProperty } from '@/base/common/jsonEdit.js';
import { DisposableStore, toDisposable } from '@/base/common/lifecycle.js';
import type { URI } from '@/base/common/uri.js';
import { ConfigurationTarget, type IConfigurationService } from '@/platform/configuration/common/configuration.js';
import type { IFileService } from '@/platform/files/common/files.js';
import type { ILogService } from '@/platform/log/common/log.js';
import type { Session } from '@/workbench/browser/session.js';

type Preferences = NonNullable<Session['account']['preferences']>;

export async function seedPreferences(preferences: Preferences, files: IFileService, resource: URI, log: ILogService) {
    const seeded = { ...preferences.values };
    try {
        const text = (await files.exists(resource)) ? (await files.readFile(resource)).value.toString() : '{}';
        const errors: ParseError[] = [];
        const cached: unknown = parse(text, errors);
        if (!errors.length && cached && typeof cached === 'object' && !Array.isArray(cached)) {
            let updated = text;
            for (const key of preferences.keys) {
                const value = seeded[key];
                if (Reflect.get(cached, key) !== value) {
                    updated = applyEdits(updated, setProperty(updated, [key], value, { tabSize: 4, insertSpaces: true }));
                }
            }
            if (updated !== text) await files.writeFile(resource, VSBuffer.fromString(updated));
        }
    } catch (error) {
        log.error(toError(error));
    }
    return (configuration: IConfigurationService) => syncPreferences(preferences, seeded, configuration, log);
}

function syncPreferences(
    preferences: Preferences,
    seeded: Record<string, unknown>,
    configuration: IConfigurationService,
    log: ILogService
) {
    const store = new DisposableStore();
    const writing = new Map<string, unknown>();

    const applyPreference = async (key: string) => {
        if (writing.has(key)) return;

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
    const onChange = (event: Event) => {
        const key: unknown = (event as CustomEvent).detail;
        if (typeof key === 'string' && preferences.keys.includes(key)) void applyPreference(key);
    };
    preferences.addEventListener('change', onChange);
    store.add(toDisposable(() => preferences.removeEventListener('change', onChange)));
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
    for (const key of preferences.keys) {
        if (preferences.values[key] !== seeded[key]) void applyPreference(key);
    }
    return store;
}
