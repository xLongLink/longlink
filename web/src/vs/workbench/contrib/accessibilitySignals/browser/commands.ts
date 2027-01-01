/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import {
    AccessibilitySignal,
    AcknowledgeDocCommentsToken,
    IAccessibilitySignalService
} from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { Action2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';

import { IPreferencesService } from '@/vs/workbench/services/preferences/common/preferences.js';

export class ShowSignalSoundHelp extends Action2 {
    static readonly ID = 'signals.sounds.help';

    constructor() {
        super({
            id: ShowSignalSoundHelp.ID,
            title: localize2('signals.sound.help', 'Help: List Signal Sounds'),
            f1: true,
            metadata: {
                description: localize(
                    'accessibility.sound.help.description',
                    'List all accessibility sounds, noises, or audio cues and configure their settings'
                )
            }
        });
    }

    override run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const accessibilitySignalService = accessor.get(IAccessibilitySignalService);
            const quickInputService = accessor.get(IQuickInputService);
            const configurationService = accessor.get(IConfigurationService);
            const accessibilityService = accessor.get(IAccessibilityService);
            const preferencesService = accessor.get(IPreferencesService);
            const userGestureSignals = [AccessibilitySignal.save, AccessibilitySignal.format];
            const items: (IQuickPickItem & { signal: AccessibilitySignal })[] =
                AccessibilitySignal.allAccessibilitySignals
                    .map((signal, _idx) => ({
                        label: userGestureSignals.includes(signal)
                            ? `${signal.name} (${configurationService.getValue<string>(signal.settingsKey + '.sound')})`
                            : signal.name,
                        signal,
                        buttons: userGestureSignals.includes(signal)
                            ? [
                                  {
                                      iconClass: ThemeIcon.asClassName(Codicon.settingsGear),
                                      tooltip: localize('sounds.help.settings', 'Configure Sound'),
                                      alwaysVisible: true
                                  }
                              ]
                            : []
                    }))
                    .sort((a, b) => a.label.localeCompare(b.label));
            const disposables = new DisposableStore();
            const qp = disposables.add(
                quickInputService.createQuickPick<IQuickPickItem & { signal: AccessibilitySignal }>()
            );
            qp.items = items;
            qp.selectedItems = items.filter(
                (i) =>
                    accessibilitySignalService.isSoundEnabled(i.signal) ||
                    (userGestureSignals.includes(i.signal) &&
                        configurationService.getValue(i.signal.settingsKey + '.sound') !== 'never')
            );
            disposables.add(
                qp.onDidAccept(() => {
                    const enabledSounds = qp.selectedItems.map((i) => i.signal);
                    const disabledSounds = items.map((i) => i.signal).filter((i) => !enabledSounds.includes(i));
                    for (const signal of enabledSounds) {
                        const { announcement } = configurationService.getValue<{
                            sound: string;
                            announcement?: string;
                        }>(signal.settingsKey);
                        const sound = userGestureSignals.includes(signal)
                            ? 'userGesture'
                            : accessibilityService.isScreenReaderOptimized()
                              ? 'auto'
                              : 'on';
                        if (announcement) {
                            configurationService
                                .updateValue(signal.settingsKey, { sound, announcement })
                                ?.catch(onUnexpectedError);
                        } else {
                            configurationService.updateValue(signal.settingsKey, { sound })?.catch(onUnexpectedError);
                        }
                    }

                    for (const signal of disabledSounds) {
                        const announcement = configurationService.getValue(signal.settingsKey + '.announcement');
                        const sound = getDisabledSettingValue(
                            userGestureSignals.includes(signal),
                            accessibilityService.isScreenReaderOptimized()
                        );
                        const value = announcement ? { sound, announcement } : { sound };
                        configurationService.updateValue(signal.settingsKey, value)?.catch(onUnexpectedError);
                    }
                    qp.hide();
                })
            );
            disposables.add(
                qp.onDidTriggerItemButton((e) => {
                    preferencesService
                        .openUserSettings({
                            jsonEditor: true,
                            revealSetting: { key: e.item.signal.settingsKey, edit: true }
                        })
                        ?.catch(onUnexpectedError);
                })
            );
            disposables.add(
                qp.onDidChangeActive(() => {
                    accessibilitySignalService
                        .playSound(qp.activeItems[0].signal.sound.getSound(true), true, AcknowledgeDocCommentsToken)
                        ?.catch(onUnexpectedError);
                })
            );
            disposables.add(qp.onDidHide(() => disposables.dispose()));
            qp.placeholder = localize('sounds.help.placeholder', 'Select a sound to play and configure');
            qp.canSelectMany = true;
            qp.show();
        });
    }
}

function getDisabledSettingValue(isUserGestureSignal: boolean, isScreenReaderOptimized: boolean): string {
    return isScreenReaderOptimized ? (isUserGestureSignal ? 'never' : 'off') : isUserGestureSignal ? 'never' : 'auto';
}

export class ShowAccessibilityAnnouncementHelp extends Action2 {
    static readonly ID = 'accessibility.announcement.help';

    constructor() {
        super({
            id: ShowAccessibilityAnnouncementHelp.ID,
            title: localize2('accessibility.announcement.help', 'Help: List Signal Announcements'),
            f1: true,
            metadata: {
                description: localize(
                    'accessibility.announcement.help.description',
                    'List all accessibility announcements, alerts, braille messages, and configure their settings'
                )
            }
        });
    }

    override run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => {
            const accessibilitySignalService = accessor.get(IAccessibilitySignalService);
            const quickInputService = accessor.get(IQuickInputService);
            const configurationService = accessor.get(IConfigurationService);
            const accessibilityService = accessor.get(IAccessibilityService);
            const preferencesService = accessor.get(IPreferencesService);
            const userGestureSignals = [AccessibilitySignal.save, AccessibilitySignal.format];
            const items: (IQuickPickItem & { signal: AccessibilitySignal })[] =
                AccessibilitySignal.allAccessibilitySignals
                    .filter((c) => !!c.legacyAnnouncementSettingsKey)
                    .map((signal, _idx) => ({
                        label: userGestureSignals.includes(signal)
                            ? `${signal.name} (${configurationService.getValue<string>(signal.settingsKey + '.announcement')})`
                            : signal.name,
                        signal,
                        buttons: userGestureSignals.includes(signal)
                            ? [
                                  {
                                      iconClass: ThemeIcon.asClassName(Codicon.settingsGear),
                                      tooltip: localize('announcement.help.settings', 'Configure Announcement'),
                                      alwaysVisible: true
                                  }
                              ]
                            : []
                    }))
                    .sort((a, b) => a.label.localeCompare(b.label));
            const disposables = new DisposableStore();
            const qp = disposables.add(
                quickInputService.createQuickPick<IQuickPickItem & { signal: AccessibilitySignal }>()
            );
            qp.items = items;
            qp.selectedItems = items.filter(
                (i) =>
                    accessibilitySignalService.isAnnouncementEnabled(i.signal) ||
                    (userGestureSignals.includes(i.signal) &&
                        configurationService.getValue(i.signal.settingsKey + '.announcement') !== 'never')
            );
            const screenReaderOptimized = accessibilityService.isScreenReaderOptimized();
            disposables.add(
                qp.onDidAccept(() => {
                    if (!screenReaderOptimized) {
                        // announcements are off by default when screen reader is not active
                        qp.hide();
                        return;
                    }
                    const enabledAnnouncements = qp.selectedItems.map((i) => i.signal);
                    const disabledAnnouncements = AccessibilitySignal.allAccessibilitySignals.filter(
                        (cue) => !!cue.legacyAnnouncementSettingsKey && !enabledAnnouncements.includes(cue)
                    );
                    for (const signal of enabledAnnouncements) {
                        const { sound } = configurationService.getValue<{ sound: string; announcement?: string }>(
                            signal.settingsKey
                        );
                        const announcement = userGestureSignals.includes(signal)
                            ? 'userGesture'
                            : signal.announcementMessage && accessibilityService.isScreenReaderOptimized()
                              ? 'auto'
                              : undefined;
                        configurationService
                            .updateValue(signal.settingsKey, { sound, announcement })
                            ?.catch(onUnexpectedError);
                    }

                    for (const signal of disabledAnnouncements) {
                        const announcement = getDisabledSettingValue(userGestureSignals.includes(signal), true);
                        const sound = configurationService.getValue(signal.settingsKey + '.sound');
                        const value = announcement ? { sound, announcement } : { sound };
                        configurationService.updateValue(signal.settingsKey, value)?.catch(onUnexpectedError);
                    }
                    qp.hide();
                })
            );
            disposables.add(
                qp.onDidTriggerItemButton((e) => {
                    preferencesService
                        .openUserSettings({
                            jsonEditor: true,
                            revealSetting: { key: e.item.signal.settingsKey, edit: true }
                        })
                        ?.catch(onUnexpectedError);
                })
            );
            disposables.add(qp.onDidHide(() => disposables.dispose()));
            qp.placeholder = screenReaderOptimized
                ? localize('announcement.help.placeholder', 'Select an announcement to configure')
                : localize(
                      'announcement.help.placeholder.disabled',
                      'Screen reader is not active, announcements are disabled by default.'
                  );
            qp.canSelectMany = true;
            qp.show();
        });
    }
}
