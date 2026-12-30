/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Keybinding, ResolvedKeybinding, SingleModifierChord } from '@vswork/core/common/keybindings.js';
import { FileAccess } from '@vswork/core/common/network.js';
import * as path from '@vswork/core/common/path.js';
import { Promises } from '@vswork/core/node/pfs.js';
import { IKeyboardEvent } from '@vswork/platform/keybinding/common/keybinding.js';
import { IKeyboardMapper } from '@vswork/platform/keyboardLayout/common/keyboardMapper.js';

export interface IResolvedKeybinding {
    label: string | null;
    ariaLabel: string | null;
    electronAccelerator: string | null;
    userSettingsLabel: string | null;
    isWYSIWYG: boolean;
    isMultiChord: boolean;
    dispatchParts: (string | null)[];
    singleModifierDispatchParts: (SingleModifierChord | null)[];
}

function toIResolvedKeybinding(kb: ResolvedKeybinding): IResolvedKeybinding {
    return {
        label: kb.getLabel(),
        ariaLabel: kb.getAriaLabel(),
        electronAccelerator: kb.getElectronGlobalShortcutAccelerator(),
        userSettingsLabel: kb.getUserSettingsLabel(),
        isWYSIWYG: kb.isWYSIWYG(),
        isMultiChord: kb.hasMultipleChords(),
        dispatchParts: kb.getDispatchChords(),
        singleModifierDispatchParts: kb.getSingleModifierDispatchChords()
    };
}

export function assertResolveKeyboardEvent(
    mapper: IKeyboardMapper,
    keyboardEvent: IKeyboardEvent,
    expected: IResolvedKeybinding
): void {
    const actual = toIResolvedKeybinding(mapper.resolveKeyboardEvent(keyboardEvent));
    assert.deepStrictEqual(actual, expected);
}

export function assertResolveKeybinding(
    mapper: IKeyboardMapper,
    keybinding: Keybinding,
    expected: IResolvedKeybinding[]
): void {
    const actual: IResolvedKeybinding[] = mapper.resolveKeybinding(keybinding).map(toIResolvedKeybinding);
    assert.deepStrictEqual(actual, expected);
}

export async function readRawMapping<T>(file: string): Promise<T> {
    if (file.endsWith('.json')) {
        const resource = FileAccess.asFileUri(`vs/workbench/services/keybinding/test/node/${file}`);
        return JSON.parse(await fs.promises.readFile(resource.fsPath, 'utf8')) as T;
    }
    const mapping = (await import(`./${file}.js`)) as { default: T };
    return structuredClone(mapping.default);
}

export function assertMapping(writeFileIfDifferent: boolean, mapper: IKeyboardMapper, file: string): Promise<void> {
    const filePath = path.normalize(FileAccess.asFileUri(`vs/workbench/services/keybinding/test/node/${file}`).fsPath);

    return fs.promises.readFile(filePath).then((buff) => {
        const expected = buff.toString().replace(/\r\n/g, '\n');
        const actual = mapper.dumpDebugInfo().replace(/\r\n/g, '\n');
        if (actual !== expected && writeFileIfDifferent) {
            const destPath = filePath.replace(/[/\\]out[/\\]vs[/\\]workbench/, '/web/src/vs/workbench');
            Promise.resolve(Promises.writeFile(destPath, actual)).catch(onUnexpectedError);
        }
        assert.deepStrictEqual(actual, expected);
    });
}
