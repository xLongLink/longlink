/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { EditorAction, IActionOptions, ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';

import { builtinLanguages } from '@/vs/workbench/services/language/common/builtinLanguages.js';

export interface IGrammarContributions {
    getGrammar(mode: string): string;
}

const scopes = new Map<string, string>();
for (const { grammars } of builtinLanguages) {
    for (const grammar of grammars) {
        if (grammar.language) {
            scopes.set(grammar.language, grammar.scopeName);
        }
    }
}
const grammarContributions: IGrammarContributions = { getGrammar: (mode) => scopes.get(mode) ?? '' };

type IEmmetActionOptions = IActionOptions & { actionName: string };

export abstract class EmmetEditorAction extends EditorAction {
    protected emmetActionName: string;

    constructor(opts: IEmmetActionOptions) {
        super(opts);
        this.emmetActionName = opts.actionName;
    }

    private static readonly emmetSupportedModes = [
        'html',
        'css',
        'xml',
        'xsl',
        'haml',
        'jade',
        'jsx',
        'slim',
        'scss',
        'sass',
        'less',
        'stylus',
        'styl',
        'svg'
    ];

    public async run(accessor: ServicesAccessor, editor: ICodeEditor): Promise<void> {
        if (this.id === 'editor.emmet.action.expandAbbreviation') {
            await accessor
                .get(ICommandService)
                .executeCommand(
                    'emmet.expandAbbreviation',
                    EmmetEditorAction.getLanguage(editor, grammarContributions)
                );
        }
    }

    public static getLanguage(editor: ICodeEditor, grammars: IGrammarContributions) {
        const model = editor.getModel();
        const selection = editor.getSelection();

        if (!model || !selection) {
            return null;
        }

        const position = selection.getStartPosition();
        model.tokenization.tokenizeIfCheap(position.lineNumber);
        const languageId = model.getLanguageIdAtPosition(position.lineNumber, position.column);
        const syntax = languageId.split('.').pop();

        if (!syntax) {
            return null;
        }

        const checkParentMode = (): string => {
            const languageGrammar = grammars.getGrammar(syntax);
            if (!languageGrammar) {
                return syntax;
            }
            const languages = languageGrammar.split('.');
            if (languages.length < 2) {
                return syntax;
            }
            for (let i = 1; i < languages.length; i++) {
                const language = languages[languages.length - i];
                if (this.emmetSupportedModes.indexOf(language) !== -1) {
                    return language;
                }
            }
            return syntax;
        };

        return { language: syntax, parentMode: checkParentMode() };
    }
}
