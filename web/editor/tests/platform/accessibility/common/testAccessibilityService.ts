/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';

import { AccessibilitySupport, IAccessibilityService } from '../../../../../src/vs/platform/accessibility/common/accessibility.js';

export class TestAccessibilityService implements IAccessibilityService {
    declare readonly _serviceBrand: undefined;

    onDidChangeScreenReaderOptimized: IAccessibilityService['onDidChangeScreenReaderOptimized'] = Event.None;
    onDidChangeReducedMotion: IAccessibilityService['onDidChangeReducedMotion'] = Event.None;
    onDidChangeReducedTransparency: IAccessibilityService['onDidChangeReducedTransparency'] = Event.None;

    isScreenReaderOptimized(): boolean {
        return false;
    }
    isMotionReduced(): boolean {
        return true;
    }
    isTransparencyReduced(): boolean {
        return false;
    }
    alwaysUnderlineAccessKeys(): Promise<boolean> {
        return Promise.resolve(false);
    }
    setAccessibilitySupport(_accessibilitySupport: AccessibilitySupport): void {}
    getAccessibilitySupport(): AccessibilitySupport {
        return AccessibilitySupport.Unknown;
    }
    alert(_message: string): void {}
    status(_message: string): void {}
}
