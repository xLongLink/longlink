/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@vswork/editor/browser/editorExtensions.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { ViewPaneContainer } from '@/vs/workbench/browser/parts/views/viewPaneContainer.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import {
    Extensions as ViewContainerExtensions,
    IViewContainersRegistry,
    IViewsRegistry,
    ViewContainerLocation
} from '@/vs/workbench/common/views.js';
import { IViewsService } from '@/vs/workbench/services/views/common/viewsService.js';
import { REVEAL_IN_EXPLORER_COMMAND_ID } from '@/vs/workbench/contrib/files/browser/fileConstants.js';
import { testingConfiguration } from '@/vs/workbench/contrib/testing/common/configuration.js';
import { TestCommandId, Testing } from '@/vs/workbench/contrib/testing/common/constants.js';
import { ITestCoverageService, TestCoverageService } from '@/vs/workbench/contrib/testing/common/testCoverageService.js';
import { ITestExplorerFilterState, TestExplorerFilterState } from '@/vs/workbench/contrib/testing/common/testExplorerFilterState.js';
import { TestId, TestPosition } from '@/vs/workbench/contrib/testing/common/testId.js';
import { TestingContentProvider } from '@/vs/workbench/contrib/testing/common/testingContentProvider.js';
import { TestingContextKeys } from '@/vs/workbench/contrib/testing/common/testingContextKeys.js';
import { ITestingContinuousRunService, TestingContinuousRunService } from '@/vs/workbench/contrib/testing/common/testingContinuousRunService.js';
import { ITestingDecorationsService } from '@/vs/workbench/contrib/testing/common/testingDecorations.js';
import { ITestingPeekOpener } from '@/vs/workbench/contrib/testing/common/testingPeekOpener.js';
import { canUseProfileWithTest, ITestProfileService, TestProfileService } from '@/vs/workbench/contrib/testing/common/testProfileService.js';
import { ITestResultService, TestResultService } from '@/vs/workbench/contrib/testing/common/testResultService.js';
import { ITestResultStorage, TestResultStorage } from '@/vs/workbench/contrib/testing/common/testResultStorage.js';
import { ITestService } from '@/vs/workbench/contrib/testing/common/testService.js';
import { TestService } from '@/vs/workbench/contrib/testing/common/testServiceImpl.js';
import { ITestItem, ITestRunProfileReference, TestRunProfileBitset } from '@/vs/workbench/contrib/testing/common/testTypes.js';
import { CodeCoverageDecorations } from '@/vs/workbench/contrib/testing/browser/codeCoverageDecorations.js';
import { testingResultsIcon, testingViewIcon } from '@/vs/workbench/contrib/testing/browser/icons.js';
import { TestCoverageView } from '@/vs/workbench/contrib/testing/browser/testCoverageView.js';
import { allTestActions, discoverAndRunTests } from '@/vs/workbench/contrib/testing/browser/testExplorerActions.js';
import '@/vs/workbench/contrib/testing/browser/testingConfigurationUi.js';
import { TestingDecorations, TestingDecorationService } from '@/vs/workbench/contrib/testing/browser/testingDecorations.js';
import { TestingExplorerView } from '@/vs/workbench/contrib/testing/browser/testingExplorerView.js';
import {
    CloseTestPeek,
    CollapsePeekStack,
    GoToNextMessageAction,
    GoToPreviousMessageAction,
    OpenMessageInEditorAction,
    TestingOutputPeekController,
    TestingPeekOpener,
    TestResultsView,
    ToggleTestingPeekHistory
} from '@/vs/workbench/contrib/testing/browser/testingOutputPeek.js';
import { TestingProgressTrigger } from '@/vs/workbench/contrib/testing/browser/testingProgressUiService.js';
import { TestingViewPaneContainer } from '@/vs/workbench/contrib/testing/browser/testingViewPaneContainer.js';

registerSingleton(ITestService, TestService, InstantiationType.Delayed);
registerSingleton(ITestResultStorage, TestResultStorage, InstantiationType.Delayed);
registerSingleton(ITestProfileService, TestProfileService, InstantiationType.Delayed);
registerSingleton(ITestCoverageService, TestCoverageService, InstantiationType.Delayed);
registerSingleton(ITestingContinuousRunService, TestingContinuousRunService, InstantiationType.Delayed);
registerSingleton(ITestResultService, TestResultService, InstantiationType.Delayed);
registerSingleton(ITestExplorerFilterState, TestExplorerFilterState, InstantiationType.Delayed);
registerSingleton(ITestingPeekOpener, TestingPeekOpener, InstantiationType.Delayed);
registerSingleton(ITestingDecorationsService, TestingDecorationService, InstantiationType.Delayed);

const viewContainer = Registry.as<IViewContainersRegistry>(
    ViewContainerExtensions.ViewContainersRegistry
).registerViewContainer(
    {
        id: Testing.ViewletId,
        title: localize2('test', 'Testing'),
        ctorDescriptor: new SyncDescriptor(TestingViewPaneContainer),
        icon: testingViewIcon,
        alwaysUseContainerInfo: true,
        order: 6,
        openCommandActionDescriptor: {
            id: Testing.ViewletId,
            mnemonicTitle: localize({ key: 'miViewTesting', comment: ['&& denotes a mnemonic'] }, 'T&&esting'),
            // todo: coordinate with joh whether this is available
            // keybindings: { primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.US_SEMICOLON },
            order: 4
        },
        hideIfEmpty: true
    },
    ViewContainerLocation.Sidebar
);

const testResultsViewContainer = Registry.as<IViewContainersRegistry>(
    ViewContainerExtensions.ViewContainersRegistry
).registerViewContainer(
    {
        id: Testing.ResultsPanelId,
        title: localize2('testResultsPanelName', 'Test Results'),
        icon: testingResultsIcon,
        ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [
            Testing.ResultsPanelId,
            { mergeViewWithContainerWhenSingleView: true }
        ]),
        hideIfEmpty: true,
        order: 3
    },
    ViewContainerLocation.Panel,
    { doNotRegisterOpenCommand: true }
);

const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

viewsRegistry.registerViews(
    [
        {
            id: Testing.ResultsViewId,
            name: localize2('testResultsPanelName', 'Test Results'),
            containerIcon: testingResultsIcon,
            canToggleVisibility: false,
            canMoveView: true,
            when: TestingContextKeys.hasAnyResults.isEqualTo(true),
            ctorDescriptor: new SyncDescriptor(TestResultsView)
        }
    ],
    testResultsViewContainer
);

viewsRegistry.registerViewWelcomeContent(Testing.ExplorerViewId, {
    content: localize('noTestProvidersRegistered', 'No tests have been found in this workspace yet.')
});

viewsRegistry.registerViews(
    [
        {
            id: Testing.ExplorerViewId,
            name: localize2('testExplorer', 'Test Explorer'),
            ctorDescriptor: new SyncDescriptor(TestingExplorerView),
            canToggleVisibility: true,
            canMoveView: true,
            weight: 80,
            order: -999,
            containerIcon: testingViewIcon,
            when: ContextKeyExpr.greater(TestingContextKeys.providerCount.key, 0)
        },
        {
            id: Testing.CoverageViewId,
            name: localize2('testCoverage', 'Test Coverage'),
            ctorDescriptor: new SyncDescriptor(TestCoverageView),
            canToggleVisibility: true,
            canMoveView: true,
            weight: 80,
            order: -998,
            containerIcon: testingViewIcon,
            when: TestingContextKeys.isTestCoverageOpen
        }
    ],
    viewContainer
);

allTestActions.forEach(registerAction2);
registerAction2(OpenMessageInEditorAction);
registerAction2(GoToPreviousMessageAction);
registerAction2(GoToNextMessageAction);
registerAction2(CloseTestPeek);
registerAction2(ToggleTestingPeekHistory);
registerAction2(CollapsePeekStack);

registerWorkbenchContribution2(TestingContentProvider.ID, TestingContentProvider, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(TestingPeekOpener.ID, TestingPeekOpener, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(TestingProgressTrigger.ID, TestingProgressTrigger, WorkbenchPhase.Eventually);

registerEditorContribution(
    Testing.OutputPeekContributionId,
    TestingOutputPeekController,
    EditorContributionInstantiation.AfterFirstRender
);
registerEditorContribution(
    Testing.DecorationsContributionId,
    TestingDecorations,
    EditorContributionInstantiation.AfterFirstRender
);
registerEditorContribution(
    Testing.CoverageDecorationsContributionId,
    CodeCoverageDecorations,
    EditorContributionInstantiation.Eventually
);

CommandsRegistry.registerCommand({
    id: '_revealTestInExplorer',
    handler: (accessor: ServicesAccessor, testId: string | ITestItem, focus?: boolean) => {
        accessor
            .get(ITestExplorerFilterState)
            .reveal.set(typeof testId === 'string' ? testId : testId.extId, undefined);
        accessor.get(IViewsService).openView(Testing.ExplorerViewId, focus)?.catch(onUnexpectedError);
    }
});
CommandsRegistry.registerCommand({
    id: TestCommandId.StartContinousRunFromExtension,
    handler: (accessor: ServicesAccessor, profileRef: ITestRunProfileReference, tests: readonly ITestItem[]) => {
        const profiles = accessor.get(ITestProfileService);
        const collection = accessor.get(ITestService).collection;
        const profile = profiles
            .getControllerProfiles(profileRef.controllerId)
            .find((p) => p.profileId === profileRef.profileId);
        if (!profile?.supportsContinuousRun) {
            return;
        }

        const crService = accessor.get(ITestingContinuousRunService);
        for (const test of tests) {
            const found = collection.getNodeById(test.extId);
            if (found && canUseProfileWithTest(profile, found)) {
                crService.start([profile], found.item.extId);
            }
        }
    }
});
CommandsRegistry.registerCommand({
    id: TestCommandId.StopContinousRunFromExtension,
    handler: (accessor: ServicesAccessor, tests: readonly ITestItem[]) => {
        const crService = accessor.get(ITestingContinuousRunService);
        for (const test of tests) {
            crService.stop(test.extId);
        }
    }
});

CommandsRegistry.registerCommand({
    id: 'vscode.peekTestError',
    handler: (accessor: ServicesAccessor, extId: string) => {
        const lookup = accessor.get(ITestResultService).getStateById(extId);
        if (!lookup) {
            return false;
        }

        const [result, ownState] = lookup;
        const opener = accessor.get(ITestingPeekOpener);
        if (opener.tryPeekFirstError(result, ownState)) {
            // fast path
            return true;
        }

        for (const test of result.tests) {
            if (
                TestId.compare(ownState.item.extId, test.item.extId) === TestPosition.IsChild &&
                opener.tryPeekFirstError(result, test)
            ) {
                return true;
            }
        }

        return false;
    }
});

CommandsRegistry.registerCommand({
    id: 'vscode.revealTest',
    handler: async (
        accessor: ServicesAccessor,
        extId: string,
        opts?: { preserveFocus?: boolean; openToSide?: boolean }
    ) => {
        const test = accessor.get(ITestService).collection.getNodeById(extId);
        if (!test) {
            return;
        }
        const commandService = accessor.get(ICommandService);
        const fileService = accessor.get(IFileService);
        const openerService = accessor.get(IOpenerService);

        const { range, uri } = test.item;
        if (!uri) {
            return;
        }

        // If an editor has the file open, there are decorations. Try to adjust the
        // revealed range to those decorations (#133441).
        const position =
            accessor.get(ITestingDecorationsService).getDecoratedTestPosition(uri, extId) || range?.getStartPosition();

        accessor.get(ITestExplorerFilterState).reveal.set(extId, undefined);
        accessor.get(ITestingPeekOpener).closeAllPeeks();

        let isFile = true;
        try {
            if (!(await fileService.stat(uri)).isFile) {
                isFile = false;
            }
        } catch {
            // ignored
        }

        if (!isFile) {
            await commandService.executeCommand(REVEAL_IN_EXPLORER_COMMAND_ID, uri);
            return;
        }

        await openerService.open(
            position ? uri.with({ fragment: `L${position.lineNumber}:${position.column}` }) : uri,
            { openToSide: opts?.openToSide, editorOptions: { preserveFocus: opts?.preserveFocus } }
        );
    }
});

CommandsRegistry.registerCommand({
    id: 'vscode.runTestsById',
    handler: async (accessor: ServicesAccessor, group: TestRunProfileBitset, ...testIds: string[]) => {
        const testService = accessor.get(ITestService);
        await discoverAndRunTests(
            accessor.get(ITestService).collection,
            accessor.get(IProgressService),
            testIds,
            (tests) => testService.runTests({ group, tests })
        );
    }
});

CommandsRegistry.registerCommand({
    id: 'vscode.testing.getControllersWithTests',
    handler: (accessor: ServicesAccessor) => {
        const testService = accessor.get(ITestService);
        return [...testService.collection.rootItems].filter((r) => r.children.size > 0).map((r) => r.controllerId);
    }
});

CommandsRegistry.registerCommand({
    id: 'vscode.testing.getTestsInFile',
    handler: (accessor: ServicesAccessor, uri: URI) => {
        const testService = accessor.get(ITestService);
        return [...testService.collection.getNodeByUrl(uri)].map((t) => TestId.split(t.item.extId));
    }
});

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration(testingConfiguration);
