/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, getActiveDocument } from '@/vs/base/browser/dom.js';
import { Event } from '@/vs/base/common/event.js';
import { DisposableStore } from '@/vs/base/common/lifecycle.js';
import { localize2 } from '@/vs/nls.js';
import { Categories } from '@/vs/platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '@/vs/platform/actions/common/actions.js';
import { CommandsRegistry } from '@/vs/platform/commands/common/commands.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { IThemeService } from '@/vs/platform/theme/common/themeService.js';
import { TitleBarVisibleContext } from '@/vs/workbench/common/contextkeys.js';
import { IEditorGroupsContainer } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { ITitleService } from '@/vs/workbench/services/title/browser/titleService.js';
import { MultiWindowParts } from '@/ui/workbench/part.js';
import { WindowTitle } from '@/vs/workbench/browser/parts/titlebar/windowTitle.js';
import { AuxiliaryBrowserTitlebarPart, BrowserTitlebarPart, IAuxiliaryTitlebarPart, ITitleProperties, ITitleVariable, MainBrowserTitlebarPart } from '@/ui/workbench/parts/titlebar/titlebarPart.js';

export class BrowserTitleService extends MultiWindowParts<BrowserTitlebarPart> implements ITitleService {
    declare _serviceBrand: undefined;

    readonly mainPart: BrowserTitlebarPart;

    constructor(
        @IInstantiationService
        protected readonly instantiationService: IInstantiationService,
        @IStorageService storageService: IStorageService,
        @IThemeService themeService: IThemeService
    ) {
        super('workbench.titleService', themeService, storageService);

        this.mainPart = this._register(this.createMainTitlebarPart());
        this.onMenubarVisibilityChange = this.mainPart.onMenubarVisibilityChange;
        this._register(this.registerPart(this.mainPart));

        this.registerActions();
        this.registerAPICommands();
    }

    protected createMainTitlebarPart(): BrowserTitlebarPart {
        return this.instantiationService.createInstance(MainBrowserTitlebarPart);
    }

    private registerActions(): void {
        // Focus action
        const focusTitleBar = () => this.getPartByDocument(getActiveDocument())?.focus();
        this._register(
            registerAction2(
                class FocusTitleBar extends Action2 {
                    constructor() {
                        super({
                            id: `workbench.action.focusTitleBar`,
                            title: localize2('focusTitleBar', 'Focus Title Bar'),
                            category: Categories.View,
                            f1: true,
                            precondition: TitleBarVisibleContext
                        });
                    }

                    run(): void {
                        focusTitleBar();
                    }
                }
            )
        );
    }

    private registerAPICommands(): void {
        this._register(
            CommandsRegistry.registerCommand({
                id: 'registerWindowTitleVariable',
                handler: (accessor: ServicesAccessor, name: string, contextKey: string) => {
                    this.registerVariables([{ name, contextKey }]);
                },
                metadata: {
                    description: 'Registers a new title variable',
                    args: [
                        {
                            name: 'name',
                            schema: { type: 'string' },
                            description: 'The name of the variable to register'
                        },
                        {
                            name: 'contextKey',
                            schema: { type: 'string' },
                            description: 'The context key to use for the value of the variable'
                        }
                    ]
                }
            })
        );
    }

    //#region Auxiliary Titlebar Parts

    createAuxiliaryTitlebarPart(
        container: HTMLElement,
        editorGroupsContainer: IEditorGroupsContainer,
        instantiationService: IInstantiationService
    ): IAuxiliaryTitlebarPart {
        const titlebarPartContainer = $('.part.titlebar', { role: 'none' });
        titlebarPartContainer.style.position = 'relative';
        container.insertBefore(titlebarPartContainer, container.firstChild); // ensure we are first element

        const disposables = new DisposableStore();

        const titlebarPart = this.doCreateAuxiliaryTitlebarPart(
            titlebarPartContainer,
            editorGroupsContainer,
            instantiationService
        );
        disposables.add(this.registerPart(titlebarPart));

        disposables.add(
            Event.runAndSubscribe(
                titlebarPart.onDidChange,
                () => (titlebarPartContainer.style.height = `${titlebarPart.height}px`)
            )
        );
        titlebarPart.create(titlebarPartContainer);

        if (this.properties) {
            titlebarPart.updateProperties(this.properties);
        }

        if (this.variables.size) {
            titlebarPart.registerVariables(Array.from(this.variables.values()));
        }

        Event.once(titlebarPart.onWillDispose)(() => disposables.dispose());

        return titlebarPart;
    }

    protected doCreateAuxiliaryTitlebarPart(
        container: HTMLElement,
        editorGroupsContainer: IEditorGroupsContainer,
        instantiationService: IInstantiationService
    ): BrowserTitlebarPart & IAuxiliaryTitlebarPart {
        return instantiationService.createInstance(
            AuxiliaryBrowserTitlebarPart,
            container,
            editorGroupsContainer,
            this.mainPart
        );
    }

    //#endregion

    //#region Service Implementation

    readonly onMenubarVisibilityChange: Event<boolean>;

    private properties: ITitleProperties | undefined = undefined;

    updateProperties(properties: ITitleProperties): void {
        this.properties = properties;

        for (const part of this.parts) {
            part.updateProperties(properties);
        }
    }

    private readonly variables = new Map<string, ITitleVariable>();

    registerVariables(variables: ITitleVariable[]): void {
        const newVariables: ITitleVariable[] = [];

        for (const variable of variables) {
            if (!this.variables.has(variable.name)) {
                this.variables.set(variable.name, variable);
                newVariables.push(variable);
            }
        }

        for (const part of this.parts) {
            part.registerVariables(newVariables);
        }
    }

    get windowTitle(): WindowTitle {
        return this.mainPart.windowTitle;
    }

    //#endregion
}
