/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, EventEmitter, extensions } from 'vscode';

import { getContributions } from './utils/contributions';

export interface LanguageParticipants {
    readonly onDidChange: Event<void>;
    readonly documentSelector: string[];
    hasLanguage(languageId: string): boolean;
    useComments(languageId: string): boolean;
    dispose(): void;
}

export function getLanguageParticipants(): LanguageParticipants {
    const onDidChangeEmmiter = new EventEmitter<void>();
    let languages = new Set<string>();
    let comments = new Set<string>();

    function update() {
        const oldLanguages = languages;
        const oldComments = comments;

        languages = new Set();
        languages.add('json');
        languages.add('jsonc');
        comments = new Set();
        comments.add('jsonc');

        for (const extension of extensions.allAcrossExtensionHosts) {
            for (const jsonLanguageParticipant of getContributions(extension.packageJSON, 'jsonLanguageParticipants')) {
                const languageId = jsonLanguageParticipant.languageId;
                if (typeof languageId === 'string') {
                    languages.add(languageId);
                    if (jsonLanguageParticipant.comments === true) {
                        comments.add(languageId);
                    }
                }
            }
        }
        return !isEqualSet(languages, oldLanguages) || !isEqualSet(comments, oldComments);
    }
    update();

    const changeListener = extensions.onDidChange((_) => {
        if (update()) {
            onDidChangeEmmiter.fire();
        }
    });

    return {
        onDidChange: onDidChangeEmmiter.event,
        get documentSelector() {
            return Array.from(languages);
        },
        hasLanguage(languageId: string) {
            return languages.has(languageId);
        },
        useComments(languageId: string) {
            return comments.has(languageId);
        },
        dispose: () => {
            changeListener.dispose();
        }
    };
}

function isEqualSet<T>(s1: Set<T>, s2: Set<T>) {
    if (s1.size !== s2.size) {
        return false;
    }
    for (const e of s1) {
        if (!s2.has(e)) {
            return false;
        }
    }
    return true;
}
