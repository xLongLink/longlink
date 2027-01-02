// @vitest-environment happy-dom
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';
import { afterEach, expect, it, vi } from 'vitest';

import { VSBuffer } from '@/base/common/buffer.js';
import { URI } from '@/base/common/uri.js';
import { ConfigurationTarget } from '@/platform/configuration/common/configuration.js';
import { FileService } from '@/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '@/platform/log/common/log.js';
import { Preferences } from '@/site/preferences';
import { seedPreferences } from '@/workbench/browser/preferences.js';

const user = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Test',
    email: 'user@example.org',
    avatar: '',
    administrator: false,
    theme: 'system'
};

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function delayedConfiguration(text = '{}') {
    const key = 'editor.fontSize';
    const preferences = new Preferences(user.id, { [key]: 14 });
    const log = new NullLogService();
    const files = new FileService(log);
    const provider = new InMemoryFileSystemProvider();
    const resource = URI.parse('memory:/settings.json');
    files.registerProvider(resource.scheme, provider);
    await files.writeFile(resource, VSBuffer.fromString(text));
    const start = await seedPreferences(preferences, files, resource, log);
    const settings = (await files.readFile(resource)).value.toString();
    files.dispose();
    provider.dispose();
    const configuration = new TestConfigurationService({ [key]: 14 });
    const first = Promise.withResolvers<void>();
    const edit = async (value: unknown) => {
        await configuration.setUserConfiguration(key, value);
        configuration.onDidChangeConfigurationEmitter.fire({
            source: ConfigurationTarget.USER,
            affectedKeys: new Set([key]),
            change: { keys: [key], overrides: [] },
            affectsConfiguration: (setting) => setting === key
        });
    };
    const update = vi.spyOn(configuration, 'updateValue').mockImplementation(async (_, value) => {
        await first.promise;
        await edit(value);
    });
    const finish = async () => {
        first.resolve();
        for (const result of update.mock.results) await result.value;
        await preferences.flush();
    };
    return { key, preferences, configuration, finish, edit, update, settings, start };
}

it.each([18, undefined])('catches up to %s after delayed startup without echoing the change', async (value) => {
    // Arrange
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { key, preferences, configuration, finish, settings, start } = await delayedConfiguration(
        '{\n    // keep this\n    "other": true,\n    "editor.fontSize": 12,\n}'
    );
    expect(settings).toContain('// keep this');
    expect(settings).toContain('"other": true');
    expect(settings).toContain('"editor.fontSize": 14');

    // Act
    preferences.load(value === undefined ? {} : { [key]: value });
    const sync = start(configuration);
    await finish();

    // Assert
    expect(configuration.inspect(key).userLocalValue).toBe(value);
    expect(fetch).not.toHaveBeenCalled();
    sync.dispose();
    preferences.dispose();
});

it('leaves malformed settings untouched at startup', async () => {
    // Arrange
    const text = '{"editor.fontSize": ';

    // Act
    const { settings, preferences, configuration, start, update } = await delayedConfiguration(text);
    const sync = start(configuration);

    // Assert
    expect(settings).toBe(text);
    expect(update).not.toHaveBeenCalled();
    sync.dispose();
    preferences.dispose();
});

it('restores the latest remote preference after a delayed configuration event without a PATCH', async () => {
    // Arrange
    const fetch = vi.fn().mockResolvedValue(Response.json(user));
    vi.stubGlobal('fetch', fetch);
    const { key, preferences, configuration, finish, update, start } = await delayedConfiguration();
    const sync = start(configuration);

    // Act
    preferences.load({ [key]: 16 });
    preferences.load({ [key]: 14 });
    expect(update).toHaveBeenCalledOnce();
    await finish();

    // Assert
    expect(configuration.inspect(key).userLocalValue).toBe(14);
    expect(preferences.values[key]).toBe(14);
    expect(fetch).not.toHaveBeenCalled();
    sync.dispose();
    preferences.dispose();
});

it('preserves a workbench edit while an earlier preference write is pending', async () => {
    // Arrange
    const fetch = vi.fn().mockResolvedValue(Response.json(user));
    vi.stubGlobal('fetch', fetch);
    const { key, preferences, configuration, finish, edit, start } = await delayedConfiguration();
    const sync = start(configuration);
    preferences.load({ [key]: 16 });

    // Act
    await edit(18);
    await finish();

    // Assert
    expect(configuration.inspect(key).userLocalValue).toBe(18);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ preferences: { [key]: 18 } });
    sync.dispose();
    preferences.dispose();
});

it('stops queued configuration writes and ignores late events after disposal', async () => {
    // Arrange
    const { key, preferences, configuration, finish, update, start } = await delayedConfiguration();
    const sync = start(configuration);
    preferences.load({ [key]: 16 });
    preferences.load({ [key]: 18 });

    // Act
    sync.dispose();
    await finish();

    // Assert
    expect(update).toHaveBeenCalledOnce();
    expect(preferences.values[key]).toBe(18);
    preferences.dispose();
});

it('keeps every flush waiting for edits made during a PATCH', async () => {
    // Arrange
    const first = Promise.withResolvers<Response>();
    const second = Promise.withResolvers<Response>();
    const started = Promise.withResolvers<void>();
    const fetch = vi
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockImplementationOnce(() => {
            started.resolve();
            return second.promise;
        });
    vi.stubGlobal('fetch', fetch);
    const preferences = new Preferences(user.id, {});
    preferences.change('editor.tabSize', 2);
    const saving = preferences.flush();

    // Act
    preferences.change('editor.tabSize', undefined);
    const retry = preferences.flush();
    const logout = preferences.flush();
    expect(fetch).toHaveBeenCalledOnce();
    first.resolve(Response.json(user));
    await started.promise;

    // Assert
    expect(fetch).toHaveBeenLastCalledWith(
        '/api/v1/me',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ preferences: { 'editor.tabSize': null } }) })
    );
    second.resolve(new Response(null, { status: 503 }));
    const results = await Promise.allSettled([saving, retry, logout]);
    expect(results).toEqual(Array(3).fill({ status: 'rejected', reason: expect.objectContaining({ status: 503 }) }));
    preferences.dispose();
});

it('retries unconfirmed keys with the newest values after an account mismatch', async () => {
    // Arrange
    const first = Promise.withResolvers<Response>();
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(Response.json(user));
    vi.stubGlobal('fetch', fetch);
    const preferences = new Preferences(user.id, {});
    preferences.change('editor.tabSize', 2);
    preferences.change('editor.fontSize', 16);
    const saving = preferences.flush();

    // Act
    preferences.change('editor.tabSize', 8);
    first.resolve(Response.json({ ...user, id: '00000000-0000-4000-8000-000000000002' }));
    await expect(saving).rejects.toThrow('Unexpected account');
    await preferences.flush();
    await preferences.flush();

    // Assert
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
        preferences: { 'editor.tabSize': 8, 'editor.fontSize': 16 }
    });
    preferences.dispose();
});

it('applies valid remote changes and resets without echoing them or replacing unsaved keys', async () => {
    // Arrange
    const first = Promise.withResolvers<Response>();
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(Response.json(user));
    vi.stubGlobal('fetch', fetch);
    const preferences = new Preferences(user.id, { 'editor.fontSize': 14 });
    preferences.change('editor.tabSize', 2);
    const saving = preferences.flush();
    preferences.change('editor.insertSpaces', false);
    const changes: unknown[] = [];
    preferences.addEventListener('change', (event) => {
        const key = (event as CustomEvent<string>).detail;
        changes.push([key, preferences.values[key]]);
        preferences.change(key, preferences.values[key]);
    });

    // Act
    preferences.load({ 'editor.fontSize': 16, 'editor.tabSize': 4 });
    preferences.load({ 'editor.fontSize': -1 });
    preferences.load({ 'editor.fontSize': 16 });
    preferences.load({});
    first.resolve(Response.json(user));
    await saving;
    await preferences.flush();

    // Assert
    expect(changes).toEqual([
        ['editor.fontSize', 16],
        ['editor.fontSize', undefined]
    ]);
    expect(preferences.values).toMatchObject({ 'editor.tabSize': 2, 'editor.insertSpaces': false });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ preferences: { 'editor.insertSpaces': false } });
    preferences.dispose();
});

it('holds pending edits through timers, online and pagehide until resumed', async () => {
    // Arrange
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json(user));
    vi.stubGlobal('fetch', fetch);
    const preferences = new Preferences(user.id, {});
    preferences.change('editor.tabSize', 2);

    // Act
    preferences.pause();
    preferences.change('editor.fontSize', 16);
    vi.advanceTimersByTime(500);
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('pagehide'));
    await preferences.flush();
    preferences.load({ 'editor.tabSize': 4 });
    expect(fetch).not.toHaveBeenCalled();
    preferences.resume();

    // Assert
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
        preferences: { 'editor.tabSize': 2, 'editor.fontSize': 16 }
    });
    await preferences.flush();
    preferences.change('editor.tabSize', 8);
    window.dispatchEvent(new Event('pagehide'));
    expect(fetch).toHaveBeenCalledTimes(2);
    await preferences.flush();
    preferences.dispose();
});

it('isolates a resumed save from a late response to an aborted PATCH', async () => {
    // Arrange
    const first = Promise.withResolvers<Response>();
    const second = Promise.withResolvers<Response>();
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal('fetch', fetch);
    const preferences = new Preferences(user.id, {});
    preferences.change('editor.tabSize', 2);
    const saving = preferences.flush();

    // Act
    preferences.pause();
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    preferences.resume();
    const resumed = preferences.flush();
    first.resolve(Response.json(user));
    await saving;
    preferences.load({ 'editor.tabSize': 4 });

    // Assert
    expect(preferences.values['editor.tabSize']).toBe(2);
    expect(preferences.flush()).toBe(resumed);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1].signal.aborted).toBe(false);
    second.resolve(Response.json(user));
    await resumed;
    preferences.dispose();
});

it('aborts an active PATCH and stops draining on disposal', async () => {
    // Arrange
    const first = Promise.withResolvers<Response>();
    const fetch = vi.fn().mockReturnValueOnce(first.promise);
    vi.stubGlobal('fetch', fetch);
    const preferences = new Preferences(user.id, {});
    preferences.change('editor.tabSize', 2);
    const saving = preferences.flush();
    preferences.change('editor.tabSize', 8);

    // Act
    preferences.dispose();
    preferences.resume();
    first.resolve(Response.json(user));
    await saving;
    await preferences.flush();

    // Assert
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
});
