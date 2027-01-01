/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { editorBackground } from '@vswork/platform/theme/common/colorRegistry.js';
import { registerThemingParticipant } from '@vswork/platform/theme/common/themeService.js';

import { CONNECTED_EDITOR_TABS_SELECTOR } from '@/vs/workbench/browser/parts/editor/editor.js';
import {
    EDITOR_GROUP_HEADER_CONNECTED_TABS_BACKGROUND,
    EDITOR_GROUP_HEADER_TABS_BACKGROUND,
    MODERN_EDITOR_TAB_HOVER_BACKGROUND
} from '@/vs/workbench/common/theme.js';
import { ColorThemeData } from '@/vs/workbench/services/themes/common/colorThemeData.js';
import '@/vs/workbench/contrib/modernUI/browser/media/connectedEditorTabs.css';

const connectedTabsSelector = `.monaco-workbench.modern-ui-tabs${CONNECTED_EDITOR_TABS_SELECTOR}`;
const connectedEditorTabsSelector = `${connectedTabsSelector}.modern-ui`;

registerThemingParticipant((theme, collector) => {
    const background = theme.getColor(editorBackground);
    if (background) {
        collector.addRule(`${connectedTabsSelector} { --modern-ui-connected-tab-surface: ${background.toString()}; }`);
    }

    const defaultStripColor = theme.getColor(EDITOR_GROUP_HEADER_TABS_BACKGROUND) ?? background;
    const defaultStripBackground =
        background && defaultStripColor ? defaultStripColor.makeOpaque(background) : defaultStripColor;
    if (defaultStripBackground) {
        collector.addRule(
            `${connectedTabsSelector} { --modern-ui-connected-tab-strip-background: ${defaultStripBackground.toString()}; }`
        );
    }

    const hoverBackground = theme.getColor(MODERN_EDITOR_TAB_HOVER_BACKGROUND);
    if (defaultStripBackground && hoverBackground) {
        // Flatten against the strip, not the document, so the action mask and pill paint one surface.
        collector.addRule(
            `${connectedTabsSelector} { --modern-ui-connected-tab-upper-hover-background: ${hoverBackground.makeOpaque(defaultStripBackground).toString()}; }`
        );
    }

    const editorStripColor = theme.getColor(EDITOR_GROUP_HEADER_CONNECTED_TABS_BACKGROUND) ?? defaultStripColor;
    const editorStripBackground =
        background && editorStripColor ? editorStripColor.makeOpaque(background) : editorStripColor;
    const sharedEditorTabStripsSelector = `${connectedTabsSelector} .modern-ui-editor-tab-strip, ${connectedTabsSelector}.agent-sessions-workbench .part.panel.bottom.panel-labels`;
    if (editorStripBackground) {
        collector.addRule(
            `${connectedEditorTabsSelector} { --modern-ui-connected-tab-strip-background: ${editorStripBackground.toString()}; }`
        );
        collector.addRule(
            `${sharedEditorTabStripsSelector} { --modern-ui-connected-tab-strip-background: ${editorStripBackground.toString()}; }`
        );
    }
    if (editorStripBackground && hoverBackground) {
        collector.addRule(
            `${connectedEditorTabsSelector} { --modern-ui-connected-tab-upper-hover-background: ${hoverBackground.makeOpaque(editorStripBackground).toString()}; }`
        );
    }

    // A user customization of the legacy editor color takes precedence over a theme's connected strip color.
    const customizedTabsBackground =
        theme instanceof ColorThemeData &&
        theme.getColorCustomization(EDITOR_GROUP_HEADER_TABS_BACKGROUND) &&
        !theme.getColorCustomization(EDITOR_GROUP_HEADER_CONNECTED_TABS_BACKGROUND)
            ? theme.getColor(EDITOR_GROUP_HEADER_TABS_BACKGROUND)
            : undefined;
    const customizedStripBackground =
        background && customizedTabsBackground
            ? customizedTabsBackground.makeOpaque(background)
            : customizedTabsBackground;
    if (customizedStripBackground) {
        const editorSelector = `${connectedEditorTabsSelector} .part.editor`;
        collector.addRule(
            `${editorSelector} { --modern-ui-connected-tab-strip-background: ${customizedStripBackground.toString()}; }`
        );
        collector.addRule(
            `${sharedEditorTabStripsSelector} { --modern-ui-connected-tab-strip-background: ${customizedStripBackground.toString()}; }`
        );
        if (hoverBackground) {
            collector.addRule(
                `${editorSelector} { --modern-ui-connected-tab-upper-hover-background: ${hoverBackground.makeOpaque(customizedStripBackground).toString()}; }`
            );
        }
    }
});
