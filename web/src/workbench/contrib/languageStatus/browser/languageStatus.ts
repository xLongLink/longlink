/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LanguageStatus } from '@/ui/features/languageStatus/languageStatus.js';
import { Event } from '@/base/common/event.js';
import { Disposable, DisposableStore } from '@/base/common/lifecycle.js';
import { localize2 } from '@/nls.js';
import { Categories } from '@/platform/action/common/actionCommonCategories.js';
import { Action2 } from '@/platform/actions/common/actions.js';
import { ServicesAccessor } from '@/platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope } from '@/platform/storage/common/storage.js';

import { IWorkbenchContribution } from '@/workbench/common/contributions.js';
import { IEditorGroupsService, IEditorPart } from '@/workbench/services/editor/common/editorGroupsService.js';

export class LanguageStatusContribution extends Disposable implements IWorkbenchContribution {
    static readonly Id = 'status.languageStatus';

    constructor(
        @IEditorGroupsService
        private readonly editorGroupService: IEditorGroupsService
    ) {
        super();

        for (const part of editorGroupService.parts) {
            this.createLanguageStatus(part);
        }

        this._register(editorGroupService.onDidCreateAuxiliaryEditorPart((part) => this.createLanguageStatus(part)));
    }

    private createLanguageStatus(part: IEditorPart): void {
        const disposables = new DisposableStore();
        Event.once(part.onWillDispose)(() => disposables.dispose());

        const scopedInstantiationService = this.editorGroupService.getScopedInstantiationService(part);
        disposables.add(scopedInstantiationService.createInstance(LanguageStatus));
    }
}

export class ResetAction extends Action2 {
    constructor() {
        super({
            id: 'editor.inlayHints.Reset',
            title: localize2('reset', 'Reset Language Status Interaction Counter'),
            category: Categories.View,
            f1: true
        });
    }

    run(accessor: ServicesAccessor): void {
        accessor.get(IStorageService).remove('languageStatus.interactCount', StorageScope.PROFILE);
    }
}
