/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/workbench/browser/media/style.css';
import { isSafari, isStandalone } from '@vswork/core/browser/browser.js';
import { createMetaElement } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { isIOS, isWeb } from '@vswork/core/common/platform.js';
import { selectionBackground } from '@vswork/platform/theme/common/colorRegistry.js';
import { registerThemingParticipant } from '@vswork/platform/theme/common/themeService.js';

import { TITLE_BAR_ACTIVE_BACKGROUND, WORKBENCH_BACKGROUND } from '@/vs/workbench/common/theme.js';

registerThemingParticipant((theme, collector) => {
    // Background (helps for subpixel-antialiasing on Windows)
    const workbenchBackground = WORKBENCH_BACKGROUND(theme);
    collector.addRule(`.monaco-workbench { background-color: ${String(workbenchBackground)}; }`);

    // Selection (do NOT remove - https://github.com/microsoft/vscode/issues/169662)
    const windowSelectionBackground = theme.getColor(selectionBackground);
    if (windowSelectionBackground) {
        collector.addRule(`.monaco-workbench ::selection { background-color: ${String(windowSelectionBackground)}; }`);
    }

    // Update <meta name="theme-color" content=""> based on selected theme
    if (isWeb) {
        const titleBackground = theme.getColor(TITLE_BAR_ACTIVE_BACKGROUND);
        if (titleBackground) {
            const metaElementId = 'monaco-workbench-meta-theme-color';
            let metaElement = mainWindow.document.getElementById(metaElementId) as HTMLMetaElement | null;
            if (!metaElement) {
                metaElement = createMetaElement();
                metaElement.name = 'theme-color';
                metaElement.id = metaElementId;
            }

            metaElement.content = titleBackground.toString();
        }
    }

    // We disable user select on the root element, however on Safari this seems
    // to prevent any text selection in the monaco editor. As a workaround we
    // allow to select text in monaco editor instances.
    if (isSafari) {
        collector.addRule(`
			body.web {
				touch-action: none;
			}
			.monaco-workbench .monaco-editor .view-lines {
				user-select: text;
				-webkit-user-select: text;
			}
		`);
    }

    // Update body background color to ensure the home indicator area looks similar to the workbench
    if (isIOS && isStandalone()) {
        collector.addRule(`body { background-color: ${String(workbenchBackground)}; }`);
    }
});
