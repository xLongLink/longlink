/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AccessibilitySupport } from '@vswork/platform/accessibility/common/accessibility.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { TestAccessibilityService } from '@vswork/platform/tests/accessibility/common/testAccessibilityService.js';

import { EditorConfiguration, IEnvConfiguration } from '../../../../../src/vs/editor/browser/config/editorConfiguration.js';
import { EditorFontLigatures, EditorFontVariations } from '../../../../../src/vs/editor/common/config/editorOptions.js';
import { BareFontInfo, FontInfo } from '../../../../../src/vs/editor/common/config/fontInfo.js';
import { TestCodeEditorCreationOptions } from '../testCodeEditor.js';

export class TestConfiguration extends EditorConfiguration {
    constructor(opts: Readonly<TestCodeEditorCreationOptions>) {
        super(false, MenuId.EditorContext, opts, null, undefined, new TestAccessibilityService());
    }

    protected override _readEnvConfiguration(): IEnvConfiguration {
        const envConfig = (this.getRawOptions() as TestCodeEditorCreationOptions).envConfig;
        return {
            extraEditorClassName: envConfig?.extraEditorClassName ?? '',
            outerWidth: envConfig?.outerWidth ?? 100,
            outerHeight: envConfig?.outerHeight ?? 100,
            emptySelectionClipboard: envConfig?.emptySelectionClipboard ?? true,
            pixelRatio: envConfig?.pixelRatio ?? 1,
            accessibilitySupport: envConfig?.accessibilitySupport ?? AccessibilitySupport.Unknown,
            editContextSupported: true
        };
    }

    protected override _readFontInfo(_styling: BareFontInfo): FontInfo {
        return new FontInfo(
            {
                pixelRatio: 1,
                fontFamily: 'mockFont',
                fontWeight: 'normal',
                fontSize: 14,
                fontFeatureSettings: EditorFontLigatures.OFF,
                fontVariationSettings: EditorFontVariations.OFF,
                lineHeight: 19,
                letterSpacing: 1.5,
                isMonospace: true,
                typicalHalfwidthCharacterWidth: 10,
                typicalFullwidthCharacterWidth: 20,
                canUseHalfwidthRightwardsArrow: true,
                spaceWidth: 10,
                middotWidth: 10,
                wsmiddotWidth: 10,
                maxDigitWidth: 10
            },
            true
        );
    }
}
