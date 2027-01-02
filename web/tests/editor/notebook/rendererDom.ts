import { afterAll, vi } from 'bun:test';
import { JSDOM } from 'jsdom';

export function installRendererDom() {
    const { window } = new JSDOM();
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
