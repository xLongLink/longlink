import { afterAll, vi } from 'bun:test';
import { Window } from 'happy-dom';

export function installRendererDom() {
    const window = new Window();
    Object.assign(window, {
        trustedTypes: {
            createPolicy: (_name: string, rules: TrustedTypePolicyOptions) => rules
        }
    });
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', window.document);
    afterAll(() => {
        vi.unstubAllGlobals();
        window.close();
    });
}
