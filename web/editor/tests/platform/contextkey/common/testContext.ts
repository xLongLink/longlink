import type { ContextKeyValue, IContext } from '../../../../../src/vs/platform/contextkey/common/contextkey.js';

export function createContext(ctx: Record<string, ContextKeyValue>): IContext {
    function getValue<T extends ContextKeyValue>(key: string): T | undefined;
    function getValue(key: string): ContextKeyValue {
        return ctx[key];
    }
    return { getValue };
}
