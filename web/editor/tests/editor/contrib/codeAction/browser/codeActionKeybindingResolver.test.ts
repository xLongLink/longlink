/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { KeyCodeChord } from '@vswork/core/common/keybindings.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ResolvedKeybindingItem } from '@vswork/platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '@vswork/platform/keybinding/common/usLayoutResolvedKeybinding.js';

import { organizeImportsCommandId, refactorCommandId } from '../../../../../../src/vs/editor/contrib/codeAction/browser/codeAction.js';
import { CodeActionKeybindingResolver } from '../../../../../../src/vs/editor/contrib/codeAction/browser/codeActionKeybindingResolver.js';
import { CodeActionKind } from '../../../../../../src/vs/editor/contrib/codeAction/common/types.js';

suite('CodeActionKeybindingResolver', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    const refactorKeybinding = createCodeActionKeybinding(KeyCode.KeyA, refactorCommandId, {
        kind: CodeActionKind.Refactor.value
    });

    const refactorExtractKeybinding = createCodeActionKeybinding(KeyCode.KeyB, refactorCommandId, {
        kind: CodeActionKind.Refactor.append('extract').value
    });

    const organizeImportsKeybinding = createCodeActionKeybinding(KeyCode.KeyC, organizeImportsCommandId, undefined);

    test('Should match refactor keybindings', function () {
        const resolver = new CodeActionKeybindingResolver(
            createMockKeyBindingService([refactorKeybinding])
        ).getResolver();

        assert.strictEqual(resolver({ title: '' }), undefined);

        assert.strictEqual(
            resolver({ title: '', kind: CodeActionKind.Refactor.value }),
            refactorKeybinding.resolvedKeybinding
        );

        assert.strictEqual(
            resolver({ title: '', kind: CodeActionKind.Refactor.append('extract').value }),
            refactorKeybinding.resolvedKeybinding
        );

        assert.strictEqual(resolver({ title: '', kind: CodeActionKind.QuickFix.value }), undefined);
    });

    test('Should prefer most specific keybinding', function () {
        const resolver = new CodeActionKeybindingResolver(
            createMockKeyBindingService([refactorKeybinding, refactorExtractKeybinding, organizeImportsKeybinding])
        ).getResolver();

        assert.strictEqual(
            resolver({ title: '', kind: CodeActionKind.Refactor.value }),
            refactorKeybinding.resolvedKeybinding
        );

        assert.strictEqual(
            resolver({ title: '', kind: CodeActionKind.Refactor.append('extract').value }),
            refactorExtractKeybinding.resolvedKeybinding
        );
    });

    test('Organize imports should still return a keybinding even though it does not have args', function () {
        const resolver = new CodeActionKeybindingResolver(
            createMockKeyBindingService([refactorKeybinding, refactorExtractKeybinding, organizeImportsKeybinding])
        ).getResolver();

        assert.strictEqual(
            resolver({ title: '', kind: CodeActionKind.SourceOrganizeImports.value }),
            organizeImportsKeybinding.resolvedKeybinding
        );
    });
});

function createMockKeyBindingService(items: ResolvedKeybindingItem[]): IKeybindingService {
    return <IKeybindingService>{
        getKeybindings: (): readonly ResolvedKeybindingItem[] => {
            return items;
        }
    };
}

function createCodeActionKeybinding(keycode: KeyCode, command: string, commandArgs: unknown) {
    return new ResolvedKeybindingItem(
        new USLayoutResolvedKeybinding([new KeyCodeChord(false, true, false, false, keycode)], OperatingSystem.Linux),
        command,
        commandArgs,
        undefined,
        false,
        null,
        false
    );
}
