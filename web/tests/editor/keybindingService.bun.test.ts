import { expect, test } from 'bun:test';
import sinon from 'sinon';

import { IME } from '@/base/common/ime.js';
import { KeyCode } from '@/base/common/keyCodes.js';
import { OS } from '@/base/common/platform.js';
import type { ICommandService } from '@/platform/commands/common/commands.js';
import type { IContextKeyService } from '@/platform/contextkey/common/contextkey.js';
import { KeybindingResolver } from '@/platform/keybinding/common/keybindingResolver.js';
import { ResolvedKeybindingItem } from '@/platform/keybinding/common/resolvedKeybindingItem.js';
import type { INotificationService } from '@/platform/notification/common/notification.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';
import { createContext } from '@web/tests/editor/platform/contextkey/common/testContext.js';
import {
    createUSLayoutResolvedKeybinding,
    TestKeybindingService
} from '@web/tests/editor/platform/keybinding/common/keybindingsTestUtils.js';

test.each([true, false])('disposing a pending chord restores the initial IME state (%s)', (enabled) => {
    // Arrange
    const initialIME = IME.enabled;
    const binding = createUSLayoutResolvedKeybinding([KeyCode.KeyK, KeyCode.KeyI, KeyCode.KeyJ], OS);
    const item = new ResolvedKeybindingItem(binding, 'command', null, undefined, true, null, false);
    const closed: string[] = [];
    const service = new TestKeybindingService(
        new KeybindingResolver([item], [], () => {}),
        upcastPartial<IContextKeyService>({ getContext: () => createContext({}) }),
        upcastPartial<ICommandService>({}),
        upcastPartial<INotificationService>({ status: (message) => ({ close: () => closed.push(String(message)) }) })
    );
    const clock = sinon.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    try {
        enabled ? IME.enable() : IME.disable();
        service.testDispatch(KeyCode.KeyK);
        service.testDispatch(KeyCode.KeyI);
        service.testKeyUp(KeyCode.Shift);
        expect(IME.enabled).toBe(false);
        expect(clock.countTimers()).toBe(2);
        expect(closed).toHaveLength(1);

        // Act
        service.dispose();

        // Assert
        expect(service.inChordMode).toBe(false);
        expect(clock.countTimers()).toBe(0);
        expect(new Set(closed).size).toBe(2);
        expect(IME.enabled).toBe(enabled);
    } finally {
        service.dispose();
        clock.restore();
        if (IME.enabled !== initialIME) {
            initialIME ? IME.enable() : IME.disable();
        }
    }
});
