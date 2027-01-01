/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { illegalArgument } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';

import {
    EditorContributionInstantiation,
    registerEditorAction,
    registerEditorContribution
} from '@/vs/editor/browser/editorExtensions.js';
import { Range } from '@/vs/editor/common/core/range.js';
import { registerEditorFeature } from '@/vs/editor/common/editorFeatures.js';
import { IColorPresentation } from '@/vs/editor/common/languages.js';
import { HoverParticipantRegistry } from '@/vs/editor/contrib/hover/browser/hoverTypes.js';
import {
    _findColorData,
    _setupColorCommand,
    ColorPresentationsCollector,
    ExtColorDataCollector,
    IExtColorData
} from '@/vs/editor/contrib/colorPicker/browser/color.js';
import { ColorDetector } from '@/vs/editor/contrib/colorPicker/browser/colorDetector.js';
import { DefaultDocumentColorProviderFeature } from '@/vs/editor/contrib/colorPicker/browser/defaultDocumentColorProvider.js';
import { HoverColorPickerContribution } from '@/vs/editor/contrib/colorPicker/browser/hoverColorPicker/hoverColorPickerContribution.js';
import { HoverColorPickerParticipant } from '@/vs/editor/contrib/colorPicker/browser/hoverColorPicker/hoverColorPickerParticipant.js';
import {
    HideStandaloneColorPicker,
    InsertColorWithStandaloneColorPicker,
    ShowOrFocusStandaloneColorPicker
} from '@/vs/editor/contrib/colorPicker/browser/standaloneColorPicker/standaloneColorPickerActions.js';
import { StandaloneColorPickerController } from '@/vs/editor/contrib/colorPicker/browser/standaloneColorPicker/standaloneColorPickerController.js';

registerEditorAction(HideStandaloneColorPicker);
registerEditorAction(InsertColorWithStandaloneColorPicker);
registerAction2(ShowOrFocusStandaloneColorPicker);

registerEditorContribution(
    HoverColorPickerContribution.ID,
    HoverColorPickerContribution,
    EditorContributionInstantiation.BeforeFirstInteraction
);
registerEditorContribution(
    StandaloneColorPickerController.ID,
    StandaloneColorPickerController,
    EditorContributionInstantiation.AfterFirstRender
);
registerEditorContribution(ColorDetector.ID, ColorDetector, EditorContributionInstantiation.AfterFirstRender);
registerEditorFeature(DefaultDocumentColorProviderFeature);

HoverParticipantRegistry.register(HoverColorPickerParticipant);

CommandsRegistry.registerCommand('_executeDocumentColorProvider', function (accessor, ...args) {
    const [resource] = args;
    if (!(resource instanceof URI)) {
        throw illegalArgument();
    }
    const { model, colorProviderRegistry, defaultColorDecoratorsEnablement } = _setupColorCommand(accessor, resource);
    return _findColorData<IExtColorData>(
        new ExtColorDataCollector(),
        colorProviderRegistry,
        model,
        CancellationToken.None,
        defaultColorDecoratorsEnablement
    );
});

CommandsRegistry.registerCommand('_executeColorPresentationProvider', function (accessor, ...args) {
    const [color, context] = args;
    if (!context) {
        return;
    }

    const { uri, range } = context as { uri?: unknown; range?: unknown };
    if (
        !(uri instanceof URI) ||
        !Array.isArray(color) ||
        color.length !== 4 ||
        !color.every((channel: unknown) => typeof channel === 'number') ||
        !Range.isIRange(range)
    ) {
        throw illegalArgument();
    }
    const { model, colorProviderRegistry, defaultColorDecoratorsEnablement } = _setupColorCommand(accessor, uri);
    const [red, green, blue, alpha] = color;
    return _findColorData<IColorPresentation>(
        new ColorPresentationsCollector({ range: range, color: { red, green, blue, alpha } }),
        colorProviderRegistry,
        model,
        CancellationToken.None,
        defaultColorDecoratorsEnablement
    );
});
