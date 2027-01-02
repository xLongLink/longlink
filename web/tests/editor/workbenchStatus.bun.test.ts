import { afterAll, expect, mock, test, vi } from 'bun:test';
import { Window } from 'happy-dom';
import sinon from 'sinon';

import type { StandardKeyboardEvent } from '@/base/browser/keyboardEvent.js';
import { Event } from '@/base/common/event.js';
import type { IKeybindingService } from '@/platform/keybinding/common/keybinding.js';
import { type ResolutionResult, ResultKind } from '@/platform/keybinding/common/keybindingResolver.js';
import type { ILayoutService } from '@/platform/layout/browser/layoutService.js';
import { type INotificationService, NotificationsFilter } from '@/platform/notification/common/notification.js';
import type { IHostService } from '@/workbench/services/host/browser/host.js';
import type { IStatusbarService } from '@/workbench/services/statusbar/browser/statusbar.js';
import { upcastPartial } from '@web/tests/editor/core/common/mock.js';
import { TestConfigurationService } from '@web/tests/editor/platform/configuration/common/testConfigurationService.js';

const window = new Window();
vi.stubGlobal('window', window);
vi.stubGlobal('document', window.document);
vi.stubGlobal('HTMLElement', window.HTMLElement);
vi.stubGlobal('customElements', window.customElements);
afterAll(() => {
    vi.unstubAllGlobals();
    window.close();
});
const { NotificationsModel } = await import('@/workbench/common/notifications.js');
const { NotificationsStatus } = await import('@/workbench/browser/parts/notifications/notificationsStatus.js');
const { createWorkbenchDialogOptions } = await import('@/workbench/browser/parts/dialogs/dialog.js');

test.each([0, 50])('disposing notification status cancels messages with showAfter=%i', (showAfter) => {
    // Arrange
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const model = new NotificationsModel();
    const removed: string[] = [];
    const status = new NotificationsStatus(
        model,
        upcastPartial<IStatusbarService>({
            addEntry: (_, id) => ({ update() {}, dispose: () => removed.push(id) })
        }),
        upcastPartial<INotificationService>({ onDidChangeFilter: Event.None, getFilter: () => NotificationsFilter.OFF }),
        new TestConfigurationService()
    );
    try {
        // Act
        model.showStatusMessage('Saving', { showAfter, hideAfter: 100 });
        clock.tick(0);
        status.dispose();

        // Assert
        expect(clock.countTimers()).toBe(0);
        expect(removed.sort()).toEqual(showAfter ? ['status.notifications'] : ['status.message', 'status.notifications']);
    } finally {
        status.dispose();
        model.dispose();
        clock.restore();
    }
});

test.each(['info', 'pending'] as const)('%s dialogs allow paste and restrict window commands to progress', (type) => {
    // Arrange
    let commandId = 'editor.action.clipboardPasteAction';
    const options = createWorkbenchDialogOptions(
        { type },
        upcastPartial<IKeybindingService>({
            softDispatch: () => upcastPartial<ResolutionResult>({ kind: ResultKind.KbFound, commandId })
        }),
        upcastPartial<ILayoutService>({}),
        upcastPartial<IHostService>({})
    );
    const preventDefault = mock(() => {});
    const event = upcastPartial<StandardKeyboardEvent>({ preventDefault, stopPropagation() {} });

    // Act
    options.keyEventProcessor!(event);
    expect(preventDefault).not.toHaveBeenCalled();
    commandId = 'workbench.action.reloadWindow';
    options.keyEventProcessor!(event);

    // Assert
    expect(preventDefault).toHaveBeenCalledTimes(type === 'pending' ? 0 : 1);
});
