/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { DisposableStore, IDisposable, isDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { AccessibilitySupport, IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDataChannelService, NullDataChannelService } from '@vswork/platform/dataChannel/common/dataChannel.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import {
    BrandedService,
    IInstantiationService,
    ServiceIdentifier,
    ServicesAccessor
} from '@vswork/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILoggerService, ILogService, NullLoggerService, NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryServiceShape } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestAccessibilityService } from '@vswork/platform/tests/accessibility/common/testAccessibilityService.js';
import { TestClipboardService } from '@vswork/platform/tests/clipboard/common/testClipboardService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestDialogService } from '@vswork/platform/tests/dialogs/common/testDialogService.js';
import { NullHoverService } from '@vswork/platform/tests/hover/browser/nullHoverService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import {
    MockContextKeyService,
    MockKeybindingService
} from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { NullOpenerService } from '@vswork/platform/tests/opener/common/nullOpenerService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IUndoRedoService } from '@vswork/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from '@vswork/platform/undoRedo/common/undoRedoService.js';
import {
    IUserInteractionService,
    MockUserInteractionService
} from '@vswork/platform/userInteraction/browser/userInteractionService.js';

import { EditorConfiguration } from '../../../../src/vs/editor/browser/config/editorConfiguration.js';
import { IActiveCodeEditor, ICodeEditor } from '../../../../src/vs/editor/browser/editorBrowser.js';
import { ICodeEditorService } from '../../../../src/vs/editor/browser/services/codeEditorService.js';
import {
    IInlineCompletionsService,
    InlineCompletionsService
} from '../../../../src/vs/editor/browser/services/inlineCompletionsService.js';
import { View } from '../../../../src/vs/editor/browser/view.js';
import { CodeEditorWidget, ICodeEditorWidgetOptions } from '../../../../src/vs/editor/browser/widget/codeEditor/codeEditorWidget.js';
import * as editorOptions from '../../../../src/vs/editor/common/config/editorOptions.js';
import { IEditorContribution } from '../../../../src/vs/editor/common/editorCommon.js';
import { ILanguageService } from '../../../../src/vs/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '../../../../src/vs/editor/common/languages/languageConfigurationRegistry.js';
import { ITextBufferFactory, ITextModel } from '../../../../src/vs/editor/common/model.js';
import { IEditorWorkerService } from '../../../../src/vs/editor/common/services/editorWorker.js';
import { InMemoryTextModelService } from '../../../../src/vs/editor/common/services/inMemoryTextModelService.js';
import {
    ILanguageFeatureDebounceService,
    LanguageFeatureDebounceService
} from '../../../../src/vs/editor/common/services/languageFeatureDebounce.js';
import { ILanguageFeaturesService } from '../../../../src/vs/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '../../../../src/vs/editor/common/services/languageFeaturesService.js';
import { LanguageService } from '../../../../src/vs/editor/common/services/languageService.js';
import { IModelService } from '../../../../src/vs/editor/common/services/model.js';
import { ModelService } from '../../../../src/vs/editor/common/services/modelService.js';
import { ITextModelService } from '../../../../src/vs/editor/common/services/resolverService.js';
import { ITextResourcePropertiesService } from '../../../../src/vs/editor/common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '../../../../src/vs/editor/common/services/treeSitter/treeSitterLibraryService.js';
import { ViewModel } from '../../../../src/vs/editor/common/viewModel/viewModelImpl.js';
import { TestLanguageConfigurationService } from '../common/modes/testLanguageConfigurationService.js';
import { TestEditorWorkerService } from '../common/services/testEditorWorkerService.js';
import { TestTextResourcePropertiesService } from '../common/services/testTextResourcePropertiesService.js';
import { TestTreeSitterLibraryService } from '../common/services/testTreeSitterLibraryService.js';
import { instantiateTextModel } from '../common/testTextModel.js';
import { TestConfiguration } from './config/testConfiguration.js';
import { TestCodeEditorService, TestCommandService } from './editorTestServices.js';

export interface ITestCodeEditor extends IActiveCodeEditor {
    getViewModel(): ViewModel | undefined;
    registerAndInstantiateContribution<T extends IEditorContribution, Services extends BrandedService[]>(
        id: string,
        ctor: new (editor: ICodeEditor, ...services: Services) => T
    ): T;
    registerDisposable(disposable: IDisposable): void;
    runCommand(command: ITestEditorCommand, args?: unknown): void | Promise<void>;
    runCommandSync(command: ITestEditorCommand, args?: unknown): void;
    runAction(action: ITestEditorAction, args?: unknown): void | Promise<void>;
}

export interface ITestEditorCommand {
    runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor, args?: unknown): void | Promise<void>;
}

export interface ITestEditorAction {
    run(accessor: ServicesAccessor, editor: ICodeEditor, args?: unknown): void | Promise<void>;
}

export class TestCodeEditor extends CodeEditorWidget implements ICodeEditor {
    //#region testing overrides
    protected override _createConfiguration(
        isSimpleWidget: boolean,
        contextMenuId: MenuId,
        options: Readonly<TestCodeEditorCreationOptions>
    ): EditorConfiguration {
        return new TestConfiguration(options);
    }
    protected override _createView(_viewModel: ViewModel): [View, boolean] {
        // Never create a view
        return [null! as View, false];
    }
    private _hasTextFocus = false;
    public setHasTextFocus(hasTextFocus: boolean): void {
        this._hasTextFocus = hasTextFocus;
    }
    public override hasTextFocus(): boolean {
        return this._hasTextFocus;
    }
    //#endregion

    //#region Testing utils
    public getViewModel(): ViewModel | undefined {
        return this._modelData ? this._modelData.viewModel : undefined;
    }
    public registerAndInstantiateContribution<T extends IEditorContribution>(
        id: string,
        ctor: new (editor: ICodeEditor, ...services: BrandedService[]) => T
    ): T {
        const r: T = this._instantiationService.createInstance(ctor, this);
        this._contributions.set(id, r);
        return r;
    }
    public registerDisposable(disposable: IDisposable): void {
        this._register(disposable);
    }
    public runCommandSync(command: ITestEditorCommand, args?: unknown): void {
        if (this.runCommand(command, args) !== undefined) {
            throw new Error('Expected a synchronous editor command');
        }
    }
    public runCommand(command: ITestEditorCommand, args?: unknown): void | Promise<void> {
        return this._instantiationService.invokeFunction((accessor) => {
            return command.runEditorCommand(accessor, this, args);
        });
    }
    public runAction(action: ITestEditorAction, args?: unknown): void | Promise<void> {
        return this._instantiationService.invokeFunction((accessor) => {
            return action.run(accessor, this, args);
        });
    }
}

export interface TestCodeEditorCreationOptions extends editorOptions.IEditorOptions {
    /**
     * If the editor has text focus.
     * Defaults to true.
     */
    hasTextFocus?: boolean;
    /**
     * Env configuration
     */
    envConfig?: ITestEnvConfiguration;
}

export interface TestCodeEditorInstantiationOptions extends TestCodeEditorCreationOptions {
    /**
     * Services to use.
     */
    serviceCollection?: ServiceCollection;
}

export interface ITestEnvConfiguration {
    extraEditorClassName?: string;
    outerWidth?: number;
    outerHeight?: number;
    emptySelectionClipboard?: boolean;
    pixelRatio?: number;
    accessibilitySupport?: AccessibilitySupport;
}

export function withTestCodeEditor(
    text: ITextModel | string | string[] | ITextBufferFactory,
    options: TestCodeEditorInstantiationOptions,
    callback: (editor: ITestCodeEditor, viewModel: ViewModel, instantiationService: TestInstantiationService) => void
): void {
    return _withTestCodeEditor(text, options, callback);
}

export function withAsyncTestCodeEditor(
    text: ITextModel | string | string[] | ITextBufferFactory,
    options: TestCodeEditorInstantiationOptions,
    callback: (
        editor: ITestCodeEditor,
        viewModel: ViewModel,
        instantiationService: TestInstantiationService
    ) => Promise<void>
): Promise<void> {
    return asPromise(() => {
        return _withTestCodeEditor(text, options, callback);
    });
}

function isTextModel(arg: ITextModel | string | string[] | ITextBufferFactory): arg is ITextModel {
    return Boolean(arg && (arg as ITextModel).uri);
}

function _withTestCodeEditor(
    arg: ITextModel | string | string[] | ITextBufferFactory,
    options: TestCodeEditorInstantiationOptions,
    callback: (editor: ITestCodeEditor, viewModel: ViewModel, instantiationService: TestInstantiationService) => void
): void;
function _withTestCodeEditor(
    arg: ITextModel | string | string[] | ITextBufferFactory,
    options: TestCodeEditorInstantiationOptions,
    callback: (
        editor: ITestCodeEditor,
        viewModel: ViewModel,
        instantiationService: TestInstantiationService
    ) => Promise<void>
): Promise<void>;
function _withTestCodeEditor(
    arg: ITextModel | string | string[] | ITextBufferFactory,
    options: TestCodeEditorInstantiationOptions,
    callback: (
        editor: ITestCodeEditor,
        viewModel: ViewModel,
        instantiationService: TestInstantiationService
    ) => Promise<void> | void
): Promise<void> | void {
    const disposables = new DisposableStore();
    const instantiationService = createCodeEditorServices(disposables, options.serviceCollection);
    delete options.serviceCollection;

    // create a model if necessary
    let model: ITextModel;
    if (isTextModel(arg)) {
        model = arg;
    } else {
        model = disposables.add(instantiateTextModel(instantiationService, Array.isArray(arg) ? arg.join('\n') : arg));
    }

    const editor = disposables.add(instantiateTestCodeEditor(instantiationService, model, options));
    const viewModel = editor.getViewModel()!;
    viewModel.setHasFocus(true);
    const result = callback(editor, editor.getViewModel()!, instantiationService);
    if (result) {
        return result.then(() => disposables.dispose());
    }

    disposables.dispose();
}

export function createCodeEditorServices(
    disposables: Pick<DisposableStore, 'add'>,
    services: ServiceCollection = new ServiceCollection()
): TestInstantiationService {
    const serviceIdentifiers: ServiceIdentifier<unknown>[] = [];
    const define = <T, Args extends unknown[]>(id: ServiceIdentifier<T>, ctor: new (...args: Args) => T) => {
        if (!services.has(id)) {
            services.set(id, new SyncDescriptor(ctor));
        }
        serviceIdentifiers.push(id);
    };
    const defineInstance = <T>(id: ServiceIdentifier<T>, instance: T) => {
        if (!services.has(id)) {
            services.set(id, instance);
        }
        serviceIdentifiers.push(id);
    };

    define(IAccessibilityService, TestAccessibilityService);
    define(IKeybindingService, MockKeybindingService);
    define(IClipboardService, TestClipboardService);
    define(IEditorWorkerService, TestEditorWorkerService);
    defineInstance(IOpenerService, NullOpenerService);
    defineInstance(IHoverService, NullHoverService);
    define(INotificationService, TestNotificationService);
    define(IDialogService, TestDialogService);
    define(IUndoRedoService, UndoRedoService);
    define(ILanguageService, LanguageService);
    define(ILanguageConfigurationService, TestLanguageConfigurationService);
    define(IConfigurationService, TestConfigurationService);
    define(ITextResourcePropertiesService, TestTextResourcePropertiesService);
    define(IThemeService, TestThemeService);
    define(ILogService, NullLogService);
    define(IModelService, ModelService);
    define(ICodeEditorService, TestCodeEditorService);
    define(IContextKeyService, MockContextKeyService);
    define(ICommandService, TestCommandService);
    define(ITelemetryService, NullTelemetryServiceShape);
    define(ILoggerService, NullLoggerService);
    define(IDataChannelService, NullDataChannelService);
    define(
        IEnvironmentService,
        class extends mock<IEnvironmentService>() {
            declare readonly _serviceBrand: undefined;
            override isBuilt: boolean = true;
            override isExtensionDevelopment: boolean = false;
        }
    );
    define(ILanguageFeatureDebounceService, LanguageFeatureDebounceService);
    define(ILanguageFeaturesService, LanguageFeaturesService);
    define(ITreeSitterLibraryService, TestTreeSitterLibraryService);
    define(IInlineCompletionsService, InlineCompletionsService);
    define(IUserInteractionService, MockUserInteractionService);
    define(ITextModelService, InMemoryTextModelService);

    const instantiationService = disposables.add(new TestInstantiationService(services, true));
    disposables.add(
        toDisposable(() => {
            for (const id of serviceIdentifiers) {
                const instanceOrDescriptor = services.get(id);
                if (isDisposable(instanceOrDescriptor)) {
                    instanceOrDescriptor.dispose();
                }
            }
        })
    );
    return instantiationService;
}

export function createTestCodeEditor(
    model: ITextModel | undefined,
    options: TestCodeEditorInstantiationOptions = {}
): ITestCodeEditor {
    const disposables = new DisposableStore();
    const instantiationService = createCodeEditorServices(disposables, options.serviceCollection);
    delete options.serviceCollection;

    const editor = instantiateTestCodeEditor(instantiationService, model || null, options);
    editor.registerDisposable(disposables);
    return editor;
}

export function instantiateTestCodeEditor(
    instantiationService: IInstantiationService,
    model: ITextModel | null,
    options: TestCodeEditorCreationOptions = {}
): ITestCodeEditor {
    const codeEditorWidgetOptions: ICodeEditorWidgetOptions = { contributions: [] };
    const editor = instantiationService.createInstance(
        TestCodeEditor,
        document.createElement('div'),
        options,
        codeEditorWidgetOptions
    );
    if (typeof options.hasTextFocus === 'undefined') {
        options.hasTextFocus = true;
    }
    editor.setHasTextFocus(options.hasTextFocus);
    editor.setModel(model);
    const viewModel = editor.getViewModel();
    viewModel?.setHasFocus(options.hasTextFocus);
    return <ITestCodeEditor>editor;
}
