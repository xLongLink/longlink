import { expect, test } from 'bun:test';
import { mixin } from '../../src/vs/base/common/objects';
import { deepAssign, deepAssignDeleteNulls } from '../../src/vs/base/common/observableInternal/logging/debugger/utils';
import { EditorOptions } from '../../src/vs/editor/common/config/editorOptions';

type Options = typeof EditorOptions.minimap.defaultValue;
const updates: Record<string, (target: Options, update: Options) => void> = {
    mixin,
    deepAssign,
    deepAssignDeleteNulls,
    editor: (target, update) => EditorOptions.minimap.applyUpdate(target, update)
};

for (const [name, apply] of Object.entries(updates)) {
    test(`${name} updates own values without modifying inherited objects`, () => {
        const defaults = { nested: { enabled: true } };
        const target = Object.create(defaults);
        const update = { ...EditorOptions.minimap.defaultValue, nested: { enabled: false }, ['__proto__']: { nested: { enabled: false } } };
        apply(target, update);
        expect(target.nested.enabled).toBe(false);
        expect(Object.getPrototypeOf(target)).toBe(defaults);
        expect(defaults.nested.enabled).toBe(true);
    });
}
