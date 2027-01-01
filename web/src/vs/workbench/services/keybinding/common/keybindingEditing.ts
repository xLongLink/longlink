/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Queue } from '@vswork/core/common/async.js';
import * as json from '@vswork/core/common/json.js';
import { setProperty } from '@vswork/core/common/jsonEdit.js';
import { Edit } from '@vswork/core/common/jsonFormatter.js';
import { Disposable, IReference } from '@vswork/core/common/lifecycle.js';
import * as objects from '@vswork/core/common/objects.js';
import { localize } from '@vswork/core/nls.js';
import { EditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService, IUserFriendlyKeybinding } from '@vswork/platform/keybinding/common/keybinding.js';
import { ResolvedKeybindingItem } from '@vswork/platform/keybinding/common/resolvedKeybindingItem.js';

import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { IUserDataProfileService } from '@/vs/workbench/services/userDataProfile/common/userDataProfile.js';

export const IKeybindingEditingService = createDecorator<IKeybindingEditingService>('keybindingEditingService');

export interface IKeybindingEditingService {
    readonly _serviceBrand: undefined;

    addKeybinding(keybindingItem: ResolvedKeybindingItem, key: string, when: string | undefined): Promise<void>;

    editKeybinding(keybindingItem: ResolvedKeybindingItem, key: string, when: string | undefined): Promise<void>;

    removeKeybinding(keybindingItem: ResolvedKeybindingItem): Promise<void>;

    resetKeybinding(keybindingItem: ResolvedKeybindingItem): Promise<void>;
}

export class KeybindingsEditingService extends Disposable implements IKeybindingEditingService {
    public _serviceBrand: undefined;
    private queue: Queue<void>;

    constructor(
        @ITextModelService
        private readonly textModelResolverService: ITextModelService,
        @ITextFileService private readonly textFileService: ITextFileService,
        @IFileService private readonly fileService: IFileService,
        @IUserDataProfileService
        private readonly userDataProfileService: IUserDataProfileService,
        @IKeybindingService private readonly keybindingService: IKeybindingService
    ) {
        super();
        this.queue = new Queue<void>();
    }

    addKeybinding(keybindingItem: ResolvedKeybindingItem, key: string, when: string | undefined): Promise<void> {
        return this.queue.queue(() => this.doEditKeybinding(keybindingItem, key, when, true)); // queue up writes to prevent race conditions
    }

    editKeybinding(keybindingItem: ResolvedKeybindingItem, key: string, when: string | undefined): Promise<void> {
        return this.queue.queue(() => this.doEditKeybinding(keybindingItem, key, when, false)); // queue up writes to prevent race conditions
    }

    resetKeybinding(keybindingItem: ResolvedKeybindingItem): Promise<void> {
        return this.queue.queue(() => this.doResetKeybinding(keybindingItem)); // queue up writes to prevent race conditions
    }

    removeKeybinding(keybindingItem: ResolvedKeybindingItem): Promise<void> {
        return this.queue.queue(() => this.doRemoveKeybinding(keybindingItem)); // queue up writes to prevent race conditions
    }

    private async doEditKeybinding(
        keybindingItem: ResolvedKeybindingItem,
        key: string,
        when: string | undefined,
        add: boolean
    ): Promise<void> {
        const reference = await this.resolveAndValidate();
        const model = reference.object.textEditorModel;
        if (add) {
            this.updateKeybinding(keybindingItem, key, when, model, -1);
        } else {
            const userKeybindingEntries = json.parse<IUserFriendlyKeybinding[]>(model.getValue());
            const userKeybindingEntryIndex = this.findUserKeybindingEntryIndex(keybindingItem, userKeybindingEntries);
            this.updateKeybinding(keybindingItem, key, when, model, userKeybindingEntryIndex);
            if (keybindingItem.isDefault && keybindingItem.resolvedKeybinding) {
                this.removeDefaultKeybinding(keybindingItem, model);
            }
        }
        try {
            await this.save();
        } finally {
            reference.dispose();
        }
    }

    private async doRemoveKeybinding(keybindingItem: ResolvedKeybindingItem): Promise<void> {
        const reference = await this.resolveAndValidate();
        const model = reference.object.textEditorModel;
        if (keybindingItem.isDefault) {
            this.removeDefaultKeybinding(keybindingItem, model);
        } else {
            this.removeUserKeybinding(keybindingItem, model);
        }
        try {
            await this.save();
        } finally {
            reference.dispose();
        }
    }

    private async doResetKeybinding(keybindingItem: ResolvedKeybindingItem): Promise<void> {
        const reference = await this.resolveAndValidate();
        const model = reference.object.textEditorModel;
        if (!keybindingItem.isDefault) {
            this.removeUserKeybinding(keybindingItem, model);
            this.removeUnassignedDefaultKeybinding(keybindingItem, model);
        }
        try {
            await this.save();
        } finally {
            reference.dispose();
        }
    }

    private save(): ReturnType<ITextFileService['save']> {
        return this.textFileService.save(this.userDataProfileService.currentProfile.keybindingsResource);
    }

    private updateKeybinding(
        keybindingItem: ResolvedKeybindingItem,
        newKey: string,
        when: string | undefined,
        model: ITextModel,
        userKeybindingEntryIndex: number
    ): void {
        const { tabSize, insertSpaces } = model.getOptions();
        const eol = model.getEOL();
        if (userKeybindingEntryIndex !== -1) {
            // Update the keybinding with new key
            this.applyEditsToBuffer(
                setProperty(model.getValue(), [userKeybindingEntryIndex, 'key'], newKey, {
                    tabSize,
                    insertSpaces,
                    eol
                })[0],
                model
            );
            const edits = setProperty(model.getValue(), [userKeybindingEntryIndex, 'when'], when, {
                tabSize,
                insertSpaces,
                eol
            });
            if (edits.length > 0) {
                this.applyEditsToBuffer(edits[0], model);
            }
        } else {
            // Add the new keybinding with new key. A default system-wide keybinding only registers while its `when` clause
            // holds, but a user's registers always, so the user's copy is not system-wide.
            this.applyEditsToBuffer(
                setProperty(
                    model.getValue(),
                    [-1],
                    this.asObject(
                        newKey,
                        keybindingItem.command,
                        when,
                        false,
                        keybindingItem.commandArgs,
                        !keybindingItem.isDefault && keybindingItem.systemWide
                    ),
                    { tabSize, insertSpaces, eol }
                )[0],
                model
            );
        }
    }

    private removeUserKeybinding(keybindingItem: ResolvedKeybindingItem, model: ITextModel): void {
        const { tabSize, insertSpaces } = model.getOptions();
        const eol = model.getEOL();
        const userKeybindingEntries = json.parse<IUserFriendlyKeybinding[]>(model.getValue());
        const userKeybindingEntryIndex = this.findUserKeybindingEntryIndex(keybindingItem, userKeybindingEntries);
        if (userKeybindingEntryIndex !== -1) {
            this.applyEditsToBuffer(
                setProperty(model.getValue(), [userKeybindingEntryIndex], undefined, { tabSize, insertSpaces, eol })[0],
                model
            );
        }
    }

    private removeDefaultKeybinding(keybindingItem: ResolvedKeybindingItem, model: ITextModel): void {
        const { tabSize, insertSpaces } = model.getOptions();
        const eol = model.getEOL();
        const key = keybindingItem.resolvedKeybinding ? keybindingItem.resolvedKeybinding.getUserSettingsLabel() : null;
        if (key) {
            const entry: IUserFriendlyKeybinding = this.asObject(
                key,
                keybindingItem.command,
                keybindingItem.when ? keybindingItem.when.serialize() : undefined,
                true
            );
            const userKeybindingEntries = json.parse<IUserFriendlyKeybinding[]>(model.getValue());
            if (userKeybindingEntries.every((e) => !this.areSame(e, entry))) {
                this.applyEditsToBuffer(
                    setProperty(model.getValue(), [-1], entry, { tabSize, insertSpaces, eol })[0],
                    model
                );
            }
        }
    }

    private removeUnassignedDefaultKeybinding(keybindingItem: ResolvedKeybindingItem, model: ITextModel): void {
        const { tabSize, insertSpaces } = model.getOptions();
        const eol = model.getEOL();
        const userKeybindingEntries = json.parse<IUserFriendlyKeybinding[]>(model.getValue());
        const indices = this.findUnassignedDefaultKeybindingEntryIndex(keybindingItem, userKeybindingEntries).reverse();
        for (const index of indices) {
            this.applyEditsToBuffer(
                setProperty(model.getValue(), [index], undefined, { tabSize, insertSpaces, eol })[0],
                model
            );
        }
    }

    private findUserKeybindingEntryIndex(
        keybindingItem: ResolvedKeybindingItem,
        userKeybindingEntries: IUserFriendlyKeybinding[]
    ): number {
        const key = keybindingItem.resolvedKeybinding?.getUserSettingsLabel();
        return userKeybindingEntries.findLastIndex(
            (entry) =>
                entry.command === keybindingItem.command &&
                ContextKeyExpr.deserialize(entry.when)?.serialize() === keybindingItem.when?.serialize() &&
                objects.equals(entry.args ?? undefined, keybindingItem.commandArgs ?? undefined) &&
                !!entry.systemWide === keybindingItem.systemWide &&
                (!key ||
                    this.keybindingService
                        .resolveUserBinding(entry.key)
                        .some((binding) => binding.getUserSettingsLabel() === key))
        );
    }

    private findUnassignedDefaultKeybindingEntryIndex(
        keybindingItem: ResolvedKeybindingItem,
        userKeybindingEntries: IUserFriendlyKeybinding[]
    ): number[] {
        const indices: number[] = [];
        for (let index = 0; index < userKeybindingEntries.length; index++) {
            if (userKeybindingEntries[index].command === `-${keybindingItem.command}`) {
                indices.push(index);
            }
        }
        return indices;
    }

    private asObject(
        key: string,
        command: string | null,
        when: string | undefined,
        negate: boolean,
        args?: unknown,
        systemWide?: boolean
    ): IUserFriendlyKeybinding {
        const object: Partial<IUserFriendlyKeybinding> = { key };
        if (command) {
            object.command = negate ? `-${command}` : command;
        }
        if (when) {
            object.when = when;
        }
        if (args !== undefined && args !== null) {
            object.args = args;
        }
        if (systemWide) {
            object.systemWide = true;
        }
        return object as IUserFriendlyKeybinding;
    }

    private areSame(a: IUserFriendlyKeybinding, b: IUserFriendlyKeybinding): boolean {
        if (a.command !== b.command) {
            return false;
        }
        if (a.key !== b.key) {
            return false;
        }
        const whenA = ContextKeyExpr.deserialize(a.when);
        const whenB = ContextKeyExpr.deserialize(b.when);
        if ((whenA && !whenB) || (!whenA && whenB)) {
            return false;
        }
        if (whenA && whenB && !whenA.equals(whenB)) {
            return false;
        }
        if (!objects.equals(a.args, b.args)) {
            return false;
        }
        return true;
    }

    private applyEditsToBuffer(edit: Edit, model: ITextModel): void {
        const startPosition = model.getPositionAt(edit.offset);
        const endPosition = model.getPositionAt(edit.offset + edit.length);
        const range = new Range(
            startPosition.lineNumber,
            startPosition.column,
            endPosition.lineNumber,
            endPosition.column
        );
        const currentText = model.getValueInRange(range);
        const editOperation = currentText
            ? EditOperation.replace(range, edit.content)
            : EditOperation.insert(startPosition, edit.content);
        model.pushEditOperations(
            [
                new Selection(
                    startPosition.lineNumber,
                    startPosition.column,
                    startPosition.lineNumber,
                    startPosition.column
                )
            ],
            [editOperation],
            () => []
        );
    }

    private async resolveModelReference(): Promise<IReference<IResolvedTextEditorModel>> {
        const exists = await this.fileService.exists(this.userDataProfileService.currentProfile.keybindingsResource);
        if (!exists) {
            await this.textFileService.write(
                this.userDataProfileService.currentProfile.keybindingsResource,
                this.getEmptyContent(),
                { encoding: 'utf8' }
            );
        }
        return this.textModelResolverService.createModelReference(
            this.userDataProfileService.currentProfile.keybindingsResource
        );
    }

    private async resolveAndValidate(): Promise<IReference<IResolvedTextEditorModel>> {
        // Target cannot be dirty if not writing into buffer
        if (this.textFileService.isDirty(this.userDataProfileService.currentProfile.keybindingsResource)) {
            throw new Error(
                localize(
                    'errorKeybindingsFileDirty',
                    'Unable to write because the keybindings configuration file has unsaved changes. Please save it first and then try again.'
                )
            );
        }

        const reference = await this.resolveModelReference();
        const model = reference.object.textEditorModel;
        const EOL = model.getEOL();
        if (model.getValue()) {
            const parsed = this.parse(model);
            if (parsed.parseErrors.length) {
                reference.dispose();
                throw new Error(
                    localize(
                        'parseErrors',
                        'Unable to write to the keybindings configuration file. Please open it to correct errors/warnings in the file and try again.'
                    )
                );
            }
            if (parsed.result) {
                if (!Array.isArray(parsed.result)) {
                    reference.dispose();
                    throw new Error(
                        localize(
                            'errorInvalidConfiguration',
                            'Unable to write to the keybindings configuration file. It has an object which is not of type Array. Please open the file to clean up and try again.'
                        )
                    );
                }
            } else {
                const content = EOL + '[]';
                this.applyEditsToBuffer({ content, length: content.length, offset: model.getValue().length }, model);
            }
        } else {
            const content = this.getEmptyContent();
            this.applyEditsToBuffer({ content, length: content.length, offset: 0 }, model);
        }
        return reference;
    }

    private parse(model: ITextModel): { result: IUserFriendlyKeybinding[]; parseErrors: json.ParseError[] } {
        const parseErrors: json.ParseError[] = [];
        const result = json.parse<IUserFriendlyKeybinding[]>(model.getValue(), parseErrors, {
            allowTrailingComma: true,
            allowEmptyContent: true
        });
        return { result, parseErrors };
    }

    private getEmptyContent(): string {
        return (
            '// ' +
            localize('emptyKeybindingsHeader', 'Place your key bindings in this file to override the defaults') +
            '\n[\n]'
        );
    }
}

registerSingleton(IKeybindingEditingService, KeybindingsEditingService, InstantiationType.Delayed);
