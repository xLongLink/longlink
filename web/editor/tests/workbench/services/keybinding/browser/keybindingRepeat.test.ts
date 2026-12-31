/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { addDisposableListener, EventType } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { decodeKeybinding, KeyCodeChord } from '@vswork/core/common/keybindings.js';
import { EVENT_KEY_CODE_MAP, KeyChord, KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { OperatingSystem, OS } from '@vswork/core/common/platform.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import {
    Extensions as JSONExtensions,
    IJSONContributionRegistry
} from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { IKeyboardLayoutService } from '@vswork/platform/keyboardLayout/common/keyboardLayout.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import {
    FocusLeftGroup,
    FocusRightGroup,
    MoveGroupLeftAction,
    MoveGroupRightAction
} from '../../../../../../src/vs/workbench/browser/parts/editor/editorActions.js';
import { ChordRepeatContext } from '../../../../../../src/vs/workbench/common/contextkeys.js';
import {
    endKeybindingRepeatOnInput,
    WorkbenchKeybindingService
} from '../../../../../../src/vs/workbench/services/keybinding/browser/keybindingService.js';
import { FallbackKeyboardMapper } from '../../../../../../src/vs/workbench/services/keybinding/common/fallbackKeyboardMapper.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('Keybinding repeat', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    // Presses the keys of `keybinding` where `target` has focus, as a keyboard of this OS does: for an iframe, in a webview,
    // which forwards them to its window once it handled them.
    function press(keybinding: number, target: HTMLElement = mainWindow.document.body): void {
        for (const { keyCode, ctrlKey, shiftKey, altKey, metaKey } of decodeKeybinding(keybinding, OS)!
            .chords as KeyCodeChord[]) {
            const event = new KeyboardEvent('keydown', {
                bubbles: true,
                cancelable: true,
                keyCode: Number(
                    Object.keys(EVENT_KEY_CODE_MAP).find((code) => EVENT_KEY_CODE_MAP[Number(code)] === keyCode)
                ),
                ctrlKey,
                shiftKey,
                altKey,
                metaKey
            });
            if (target.tagName === 'IFRAME') {
                Object.defineProperty(event, 'target', { get: () => target });
            }
            (target.tagName === 'IFRAME' ? mainWindow : target).dispatchEvent(event);
        }
    }

    test('the keybinding service of the workbench repeats Focus and Move Editor Group with the last key of their chords alone, Focus only with its modifiers, until a click, but not after a chord from a webview or that a widget handled, nor once a widget handled Ctrl/Cmd, nor in a native or contenteditable field, and it can be created again once disposed', () => {
        [FocusLeftGroup, FocusRightGroup, MoveGroupLeftAction, MoveGroupRightAction].forEach((action) =>
            disposables.add(registerAction2(action))
        );
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const ran: string[] = [];
        instantiationService.stub(
            ICommandService,
            upcastPartial<ICommandService>({
                executeCommand: (command: string) =>
                    asPromise(() => {
                        ran.push(command);
                        return undefined;
                    })
            })
        );
        const contextKeyService = instantiationService.stub(
            IContextKeyService,
            disposables.add(new ContextKeyService(new TestConfigurationService()))
        );
        // An editor has focus, not a view.
        contextKeyService.createKey('focusedView', '');
        instantiationService.stub(
            IKeyboardLayoutService,
            upcastPartial<IKeyboardLayoutService>({
                onDidChangeKeyboardLayout: Event.None,
                getKeyboardMapper: () => new FallbackKeyboardMapper(false, OS),
                validateCurrentKeyboardMapping: () => false
            })
        );
        const keybindingService = instantiationService.createInstance(WorkbenchKeybindingService);
        const chord = (key: number) => KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, key);
        const [input, field, handling] = ['input', 'div', 'div'].map((tag) =>
            mainWindow.document.body.appendChild(mainWindow.document.createElement(tag))
        );
        disposables.add(toDisposable(() => [input, field, handling].forEach((element) => element.remove())));
        field.contentEditable = 'plaintext-only';
        // A widget that handles keys, as the Find widget does Ctrl+Down.
        disposables.add(addDisposableListener(handling, EventType.KEY_DOWN, (e) => e.preventDefault()));

        press(chord(KeyMod.CtrlCmd | KeyCode.RightArrow));
        press(KeyMod.CtrlCmd | KeyCode.LeftArrow);
        press(KeyCode.RightArrow);
        press(chord(KeyCode.RightArrow));
        press(KeyCode.LeftArrow);
        mainWindow.document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        press(KeyCode.LeftArrow);
        for (const target of [mainWindow.document.createElement('iframe'), handling]) {
            press(chord(KeyMod.CtrlCmd | KeyCode.RightArrow), target);
            press(KeyMod.CtrlCmd | KeyCode.LeftArrow);
        }
        // Ctrl/Cmd again, which a widget handled.
        press(chord(KeyMod.CtrlCmd | KeyCode.RightArrow));
        press(KeyMod.CtrlCmd | (OS === OperatingSystem.Macintosh ? KeyCode.Meta : KeyCode.Ctrl), handling);
        press(KeyMod.CtrlCmd | KeyCode.LeftArrow);
        press(chord(KeyCode.RightArrow));
        press(KeyCode.LeftArrow, field);
        input.focus();
        input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        press(chord(KeyCode.RightArrow));
        press(KeyCode.LeftArrow, input);
        keybindingService.dispose();
        const schemaRegistered = !!Registry.as<IJSONContributionRegistry>(
            JSONExtensions.JSONContribution
        ).getSchemaContributions().schemas['vscode://schemas/keybindings'];
        instantiationService.createInstance(WorkbenchKeybindingService).dispose();

        assert.deepStrictEqual(
            { ran: ran.filter((command) => command.startsWith('workbench.action.')), schemaRegistered },
            {
                ran: [
                    'workbench.action.focusRightGroup',
                    'workbench.action.focusLeftGroup',
                    'workbench.action.moveActiveEditorGroupRight',
                    'workbench.action.moveActiveEditorGroupLeft',
                    'workbench.action.focusRightGroup',
                    'workbench.action.focusRightGroup',
                    'workbench.action.focusRightGroup',
                    'workbench.action.moveActiveEditorGroupRight',
                    'workbench.action.moveActiveEditorGroupRight'
                ],
                schemaRegistered: false
            }
        );
    });

    test('a key that a widget stopped, AltGr, a click, focus leaving the window, or the window closing ends a repeat', () => {
        let ended = 0;
        const listener = endKeybindingRepeatOnInput(mainWindow, () => ended++);
        // A widget that stops the keys and clicks it gets.
        const stopping = mainWindow.document.body.appendChild(mainWindow.document.createElement('div'));
        disposables.add(toDisposable(() => stopping.remove()));
        disposables.add(addDisposableListener(stopping, EventType.KEY_DOWN, (e) => e.stopPropagation()));
        disposables.add(addDisposableListener(stopping, EventType.POINTER_DOWN, (e) => e.stopPropagation()));

        const ends = (input: () => void) => {
            const before = ended;
            input();
            return ended - before;
        };

        assert.deepStrictEqual(
            {
                key: ends(() => press(KeyCode.LeftArrow)),
                // On Linux, with no modifier set.
                altGr: ends(() =>
                    mainWindow.document.body.dispatchEvent(
                        new KeyboardEvent('keydown', { bubbles: true, key: 'AltGraph' })
                    )
                ),
                stoppedKey: ends(() => press(KeyCode.LeftArrow, stopping)),
                keyAfterStoppedKey: ends(() => press(KeyCode.LeftArrow)),

                click: ends(() => stopping.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))),
                blur: ends(() => mainWindow.dispatchEvent(new FocusEvent('blur'))),
                closing: ends(() => listener.dispose())
            },
            { key: 0, altGr: 1, stoppedKey: 0, keyAfterStoppedKey: 1, click: 1, blur: 1, closing: 1 }
        );
    });

    test('the last key of a chord repeats it in an editor except in the terminal or while suggestions, inline suggestions or parameter hints show', () => {
        const holds = (keys: string[]) => {
            const context = disposables.add(new ContextKeyService(new TestConfigurationService()));
            keys.forEach((key) => context.createKey(key, true));
            return context.contextMatchesRules(ChordRepeatContext);
        };
        assert.deepStrictEqual(
            [
                [],
                ['inputFocus', 'textInputFocus'],
                ['terminalFocus'],
                ['suggestWidgetVisible'],
                ['inlineSuggestionVisible'],
                ['parameterHintsVisible']
            ].map(holds),
            [true, true, false, false, false, false]
        );
    });
});
