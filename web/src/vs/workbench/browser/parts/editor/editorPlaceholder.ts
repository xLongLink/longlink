/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import '@/vs/workbench/browser/parts/editor/media/editorplaceholder.css';
import { $, clearNode, Dimension, EventHelper, size } from '@vswork/core/browser/dom.js';
import { ButtonBar } from '@vswork/ui/base/button/button.js';
import { SimpleIconLabel } from '@vswork/ui/base/iconLabel/simpleIconLabel.js';
import { DomScrollableElement } from '@vswork/ui/base/scrollbar/scrollableElement.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { DisposableStore, IDisposable, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { ScrollbarVisibility } from '@vswork/core/common/scrollable.js';
import Severity from '@vswork/core/common/severity.js';
import { truncate } from '@vswork/core/common/strings.js';
import { assertReturnsAllDefined } from '@vswork/core/common/types.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { EditorOpenSource, IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import {
    FileChangeType,
    FileOperationError,
    FileOperationResult,
    IFileService
} from '@vswork/platform/files/common/files.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { defaultButtonStyles } from '@vswork/platform/theme/browser/defaultStyles.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import {
    isSingleFolderWorkspaceIdentifier,
    IWorkspaceContextService,
    toWorkspaceIdentifier
} from '@vswork/platform/workspace/common/workspace.js';

import { IEditorOpenContext, isEditorOpenError } from '@/vs/workbench/common/editor.js';
import { EditorInput } from '@/vs/workbench/common/editor/editorInput.js';
import { IEditorGroup } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { showWindowLogActionId } from '@/vs/workbench/services/log/common/logConstants.js';
import { computeEditorAriaLabel, EditorPaneDescriptor } from '@/vs/workbench/browser/editor.js';
import { EditorPane } from '@/vs/workbench/browser/parts/editor/editorPane.js';

export interface IEditorPlaceholderContents {
    icon: string;
    label: string;
    actions: IEditorPlaceholderContentsAction[];
}

export interface IEditorPlaceholderContentsAction {
    label: string;
    run: () => unknown;
}

export interface IErrorEditorPlaceholderOptions extends IEditorOptions {
    error?: Error;
}

export abstract class EditorPlaceholder extends EditorPane {
    private static readonly PLACEHOLDER_LABEL_MAX_LENGTH = 1024;

    private container: HTMLElement | undefined;
    private scrollbar: DomScrollableElement | undefined;
    private readonly inputDisposable = this._register(new MutableDisposable());

    constructor(
        id: string,
        group: IEditorGroup,
        @ITelemetryService telemetryService: ITelemetryService,
        @IThemeService themeService: IThemeService,
        @IStorageService storageService: IStorageService
    ) {
        super(id, group, telemetryService, themeService, storageService);
    }

    protected createEditor(parent: HTMLElement): void {
        // Container
        this.container = $('.monaco-editor-pane-placeholder', {
            tabIndex: 0 // enable focus support from the editor part (do not remove)
        });
        this.container.style.outline = 'none';

        // Custom Scrollbars
        this.scrollbar = this._register(
            new DomScrollableElement(this.container, {
                horizontal: ScrollbarVisibility.Auto,
                vertical: ScrollbarVisibility.Auto
            })
        );
        parent.appendChild(this.scrollbar.getDomNode());
    }

    override async setInput(
        input: EditorInput,
        options: IEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ): Promise<void> {
        await super.setInput(input, options, context, token);

        // Check for cancellation
        if (token.isCancellationRequested) {
            return;
        }

        // Render Input
        this.inputDisposable.value = await this.renderInput(input, options);
    }

    private async renderInput(input: EditorInput, options: IEditorOptions | undefined): Promise<IDisposable> {
        const [container, scrollbar] = assertReturnsAllDefined(this.container, this.scrollbar);

        // Reset any previous contents
        clearNode(container);

        // Delegate to implementation for contents
        const disposables = new DisposableStore();
        const { icon, label, actions } = await this.getContents(input, options, disposables);
        const truncatedLabel = truncate(label, EditorPlaceholder.PLACEHOLDER_LABEL_MAX_LENGTH);

        // Icon
        const iconContainer = container.appendChild($('.editor-placeholder-icon-container'));
        const iconWidget = disposables.add(new SimpleIconLabel(iconContainer));
        iconWidget.text = icon;

        // Label
        const labelContainer = container.appendChild($('.editor-placeholder-label-container'));
        const labelWidget = $('span');
        labelWidget.textContent = truncatedLabel;
        labelContainer.appendChild(labelWidget);

        // ARIA label
        container.setAttribute(
            'aria-label',
            `${computeEditorAriaLabel(input, undefined, this.group, undefined)}, ${truncatedLabel}`
        );

        // Buttons
        if (actions.length) {
            const actionsContainer = container.appendChild($('.editor-placeholder-buttons-container'));
            const buttons = disposables.add(new ButtonBar(actionsContainer));

            for (let i = 0; i < actions.length; i++) {
                const button = disposables.add(buttons.addButton({ ...defaultButtonStyles, secondary: i !== 0 }));

                button.label = actions[i].label;
                disposables.add(
                    button.onDidClick((e) => {
                        if (e) {
                            EventHelper.stop(e, true);
                        }

                        actions[i].run();
                    })
                );
            }
        }

        // Adjust scrollbar
        scrollbar.scanDomNode();

        return disposables;
    }

    protected abstract getContents(
        input: EditorInput,
        options: IEditorOptions | undefined,
        disposables: DisposableStore
    ): IEditorPlaceholderContents | Promise<IEditorPlaceholderContents>;

    override clearInput(): void {
        if (this.container) {
            clearNode(this.container);
        }

        this.inputDisposable.clear();

        super.clearInput();
    }

    layout(dimension: Dimension): void {
        const [container, scrollbar] = assertReturnsAllDefined(this.container, this.scrollbar);

        // Pass on to Container
        size(container, dimension.width, dimension.height);

        // Adjust scrollbar
        scrollbar.scanDomNode();

        // Toggle responsive class
        container.classList.toggle('max-height-200px', dimension.height <= 200);
    }

    override focus(): void {
        super.focus();

        this.container?.focus();
    }

    override dispose(): void {
        this.container?.remove();

        super.dispose();
    }
}

export class WorkspaceTrustRequiredPlaceholderEditor extends EditorPlaceholder {
    static readonly ID = 'workbench.editors.workspaceTrustRequiredEditor';
    private static readonly LABEL = localize('trustRequiredEditor', 'Workspace Trust Required');

    static readonly DESCRIPTOR = EditorPaneDescriptor.create(this, this.ID, this.LABEL);

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetryService: ITelemetryService,
        @IThemeService themeService: IThemeService,
        @ICommandService private readonly commandService: ICommandService,
        @IWorkspaceContextService
        private readonly workspaceService: IWorkspaceContextService,
        @IStorageService storageService: IStorageService
    ) {
        super(WorkspaceTrustRequiredPlaceholderEditor.ID, group, telemetryService, themeService, storageService);
    }

    override getTitle(): string {
        return WorkspaceTrustRequiredPlaceholderEditor.LABEL;
    }

    protected getContents(): IEditorPlaceholderContents {
        return {
            icon: '$(workspace-untrusted)',
            label: isSingleFolderWorkspaceIdentifier(toWorkspaceIdentifier(this.workspaceService.getWorkspace()))
                ? localize(
                      'requiresFolderTrustText',
                      'The file is not displayed in the editor because trust has not been granted to the folder.'
                  )
                : localize(
                      'requiresWorkspaceTrustText',
                      'The file is not displayed in the editor because trust has not been granted to the workspace.'
                  ),
            actions: [
                {
                    label: localize('manageTrust', 'Manage Workspace Trust'),
                    run: () => this.commandService.executeCommand('workbench.trust.manage')
                }
            ]
        };
    }
}

export class ErrorPlaceholderEditor extends EditorPlaceholder {
    private static readonly ID = 'workbench.editors.errorEditor';
    private static readonly LABEL = localize('errorEditor', 'Error Editor');

    static readonly DESCRIPTOR = EditorPaneDescriptor.create(this, this.ID, this.LABEL);

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetryService: ITelemetryService,
        @IThemeService themeService: IThemeService,
        @IStorageService storageService: IStorageService,
        @IFileService private readonly fileService: IFileService,
        @IDialogService private readonly dialogService: IDialogService,
        @ICommandService private readonly commandService: ICommandService
    ) {
        super(ErrorPlaceholderEditor.ID, group, telemetryService, themeService, storageService);
    }

    protected getContents(
        input: EditorInput,
        options: IErrorEditorPlaceholderOptions,
        disposables: DisposableStore
    ): IEditorPlaceholderContents {
        const resource = input.resource;
        const error = options.error;
        const isFileNotFound =
            (<FileOperationError | undefined>error)?.fileOperationResult === FileOperationResult.FILE_NOT_FOUND;

        // Error Label
        let label: string;
        if (isFileNotFound) {
            label = localize(
                'unavailableResourceErrorEditorText',
                'The editor could not be opened because the file was not found.'
            );
        } else if (isEditorOpenError(error) && error.forceMessage) {
            label = error.message;
        } else if (error) {
            label = localize(
                'unknownErrorEditorTextWithError',
                'The editor could not be opened due to an unexpected error. Please consult the log for more details.'
            );
        } else {
            label = localize(
                'unknownErrorEditorTextWithoutError',
                'The editor could not be opened due to an unexpected error.'
            );
        }

        // Error Icon
        let icon = '$(error)';
        if (isEditorOpenError(error)) {
            if (error.forceSeverity === Severity.Info) {
                icon = '$(info)';
            } else if (error.forceSeverity === Severity.Warning) {
                icon = '$(warning)';
            }
        }

        // Actions
        let actions: IEditorPlaceholderContentsAction[] | undefined;
        if (isEditorOpenError(error) && error.actions.length > 0) {
            actions = error.actions.map((action) => {
                return {
                    label: action.label,
                    run: () => {
                        const result = action.run();
                        if (result instanceof Promise) {
                            result.catch((error) => this.dialogService.error(toErrorMessage(error)));
                        }
                    }
                };
            });
        } else {
            actions = [
                {
                    label: localize('retry', 'Try Again'),
                    run: () =>
                        this.group.openEditor(input, {
                            ...options,
                            source: EditorOpenSource.USER /* explicit user gesture */
                        })
                },
                {
                    label: localize('showLogs', 'Show Logs'),
                    run: () => this.commandService.executeCommand(showWindowLogActionId)
                }
            ];
        }

        // Auto-reload when file is added
        if (isFileNotFound && resource && this.fileService.hasProvider(resource)) {
            disposables.add(
                this.fileService.onDidFilesChange((e) => {
                    if (e.contains(resource, FileChangeType.ADDED, FileChangeType.UPDATED)) {
                        this.group.openEditor(input, options)?.catch(onUnexpectedError);
                    }
                })
            );
        }

        return { icon, label, actions: actions ?? [] };
    }
}
