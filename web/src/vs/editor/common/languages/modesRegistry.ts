/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Mimes } from '@vswork/core/common/mime.js';
import * as nls from '@vswork/core/nls.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { ILanguageExtensionPoint } from '@/vs/editor/common/languages/language.js';

// Define extension point ids
export const Extensions = { ModesRegistry: 'editor.modesRegistry' };

export class EditorModesRegistry extends Disposable {
    private readonly _languages: ILanguageExtensionPoint[];

    private readonly _onDidChangeLanguages = this._register(new Emitter<void>());
    public readonly onDidChangeLanguages: Event<void> = this._onDidChangeLanguages.event;

    constructor() {
        super();
        this._languages = [];
    }

    public registerLanguage(def: ILanguageExtensionPoint): IDisposable {
        this._languages.push(def);
        this._onDidChangeLanguages.fire(undefined);
        return {
            dispose: () => {
                for (let i = 0, len = this._languages.length; i < len; i++) {
                    if (this._languages[i] === def) {
                        this._languages.splice(i, 1);
                        return;
                    }
                }
            }
        };
    }

    public getLanguages(): ReadonlyArray<ILanguageExtensionPoint> {
        return this._languages;
    }
}

export const ModesRegistry = new EditorModesRegistry();
Registry.add(Extensions.ModesRegistry, ModesRegistry);

export const PLAINTEXT_LANGUAGE_ID = 'plaintext';
export const PLAINTEXT_EXTENSION = '.txt';

ModesRegistry.registerLanguage({
    id: PLAINTEXT_LANGUAGE_ID,
    extensions: [PLAINTEXT_EXTENSION],
    aliases: [nls.localize('plainText.alias', 'Plain Text'), 'text'],
    mimetypes: [Mimes.text]
});

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerDefaultConfigurations([
    {
        overrides: {
            '[plaintext]': {
                'editor.unicodeHighlight.ambiguousCharacters': false,
                'editor.unicodeHighlight.invisibleCharacters': false
            },
            // TODO: Below is a workaround for: https://github.com/microsoft/vscode/issues/240567
            '[go]': { 'editor.insertSpaces': false },
            '[makefile]': { 'editor.insertSpaces': false },
            '[shellscript]': { 'files.eol': '\n' },
            '[yaml]': { 'editor.insertSpaces': true, 'editor.tabSize': 2 }
        }
    }
]);
