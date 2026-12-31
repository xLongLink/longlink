/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { OS } from '@vswork/core/common/platform.js';

import { CommandsRegistry } from '../../../../../src/vs/platform/commands/common/commands.js';
import { IContextKeyService } from '../../../../../src/vs/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../src/vs/platform/instantiation/common/instantiation.js';
import { KeybindingResolver, ResultKind } from '../../../../../src/vs/platform/keybinding/common/keybindingResolver.js';
import { KeybindingsRegistry } from '../../../../../src/vs/platform/keybinding/common/keybindingsRegistry.js';
import { ResolvedKeybindingItem } from '../../../../../src/vs/platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '../../../../../src/vs/platform/keybinding/common/usLayoutResolvedKeybinding.js';

/** Routes the real action-widget keybindings in tests and fixtures without a workbench keybinding service. */
export function registerActionWidgetTestKeybindings(
    container: HTMLElement,
    contextKeyService: IContextKeyService,
    instantiationService: IInstantiationService
) {
    const commands = new Set([
        'hideCodeActionWidget',
        'clearFilterCodeActionWidget',
        'selectPrevCodeAction',
        'selectNextCodeAction',
        'toggleSectionCodeAction',
        'acceptSelectedCodeAction'
    ]);
    const bindings = KeybindingsRegistry.getDefaultKeybindingsForOS(OS)
        .filter((item) => item.command && commands.has(item.command) && item.keybinding)
        .map(
            (item) =>
                new ResolvedKeybindingItem(
                    USLayoutResolvedKeybinding.resolveKeybinding(item.keybinding!, OS)[0],
                    item.command,
                    item.commandArgs,
                    item.when ?? undefined,
                    true,
                    null,
                    false
                )
        );
    const resolver = new KeybindingResolver(bindings, [], () => {});
    return dom.addStandardDisposableListener(container, 'keydown', (event) => {
        if (event.browserEvent.defaultPrevented || event.browserEvent.isComposing) {
            return;
        }
        const chord = new USLayoutResolvedKeybinding([event.toKeyCodeChord()], OS).getDispatchChords()[0];
        if (!chord) {
            return;
        }
        const result = resolver.resolve({ getValue: (key) => contextKeyService.getContextKeyValue(key) }, [], chord);
        if (result.kind === ResultKind.KbFound && result.commandId) {
            dom.EventHelper.stop(event, true);
            instantiationService.invokeFunction(CommandsRegistry.getCommand(result.commandId)!.handler);
        }
    });
}
