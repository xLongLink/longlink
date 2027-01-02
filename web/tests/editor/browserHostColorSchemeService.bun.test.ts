import { afterEach, expect, mock, test, vi } from 'bun:test';
import { getEventListeners } from 'node:events';
import type { IBrowserWorkbenchEnvironmentService } from '@/workbench/services/environment/browser/environmentService';

afterEach(() => {
    vi.unstubAllGlobals();
});

test('host colors follow live system and account changes until disposal', async () => {
    const dark = Object.assign(new EventTarget(), { matches: false });
    const light = Object.assign(new EventTarget(), { matches: false });
    const forced = Object.assign(new EventTarget(), { matches: false });
    const queries = new Map([
        ['(prefers-color-scheme: dark)', dark],
        ['(prefers-color-scheme: light)', light],
        ['(forced-colors: active)', forced]
    ]);
    const matchMedia = mock((query: string) => queries.get(query));
    vi.stubGlobal('window', { matchMedia });
    const { BrowserHostColorSchemeService } = await import(
        '@/workbench/services/themes/browser/browserHostColorSchemeService'
    );
    const account = Object.assign(new EventTarget(), { user: { theme: 'system' } });
    const service = new BrowserHostColorSchemeService({
        options: { platformAccount: account }
    } as unknown as IBrowserWorkbenchEnvironmentService);
    const changes: boolean[][] = [];
    service.onDidChangeColorScheme(() => changes.push([service.dark, service.highContrast]));

    dark.matches = true;
    dark.dispatchEvent(new Event('change'));
    account.user.theme = 'light';
    account.dispatchEvent(new Event('change'));
    forced.matches = true;
    forced.dispatchEvent(new Event('change'));
    service.dispose();

    expect(changes).toEqual([
        [true, false],
        [false, false],
        [false, true]
    ]);
    expect(matchMedia).toHaveBeenCalledTimes(3);
    for (const source of [dark, forced, account]) {
        expect(getEventListeners(source, 'change')).toHaveLength(0);
    }
});
