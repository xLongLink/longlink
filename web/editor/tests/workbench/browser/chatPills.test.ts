/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { getWindow } from '@vswork/core/browser/dom.js';
import { Gesture } from '@vswork/core/browser/touch.js';
import type { IManagedHoverOptions } from '@vswork/core/browser/ui/hover/hover.js';
import { getBaseLayerHoverDelegate, setBaseLayerHoverDelegate } from '@vswork/core/browser/ui/hover/hoverDelegate2.js';
import { ensureCodeWindow, mainWindow } from '@vswork/core/browser/window.js';
import { Action } from '@vswork/core/common/actions.js';
import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { decodeBase64, VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, derived, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { isLinuxWebKit } from '@vswork/core/tests/browser/linuxWebKit.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IFileContent, IFileService } from '@vswork/platform/files/common/files.js';
import sinon from 'sinon';

import { createChatImageHoverContent } from '../../../src/vs/workbench/browser/chatImagePreview.js';
import {
    type ChatPillsCompactMode,
    ChatPillsRow,
    ChatPillsWidget,
    createChatPillImagePreview,
    createChatPillMediaPreview,
    getChatPillEntryHoverContents,
    getChatReferencePillPresentation,
    type IChatPill,
    type IChatPillEntry,
    withChatPillHoverLabel
} from '../../../src/vs/workbench/browser/chatPills.js';
import { ChatResourcePillActionViewItem } from '../../../src/vs/workbench/browser/chatResourcePill.js';
import { DEFAULT_LABELS_CONTAINER, ResourceLabels } from '../../../src/vs/workbench/browser/labels.js';
import { workbenchInstantiationService } from './workbenchTestServices.js';

const getResourcePillHoverOptions = Reflect.get(ChatResourcePillActionViewItem.prototype, 'getHoverOptions') as (
    this: ChatResourcePillActionViewItem
) => IManagedHoverOptions | undefined;

suite('ChatPills', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const kind of ['pullRequest', 'issue'] as const) {
        const typeLabel = kind === 'pullRequest' ? 'Pull Request' : 'Issue';
        for (const title of [undefined, '', 'Live title']) {
            test(`${kind} keeps identity separate from ${title === undefined ? 'missing' : title === '' ? 'empty' : 'resolved'} titles`, () => {
                const result = getChatReferencePillPresentation(kind, '#123', title);
                assert.deepStrictEqual(result, {
                    resourceLabel: `${typeLabel} #123${title ? ': Live title' : ''}`,
                    entry: {
                        label: title || typeLabel,
                        badge: '#123',
                        badgeBeforeLabel: true,
                        pillLabel: '#123',
                        className: 'chat-pill-reference',
                        preserveLabelOnRefresh: title !== undefined,
                        ariaLabel: `Open ${typeLabel} #123${title ? ': Live title' : ''}`,
                        dropdownAriaLabel: `#123, Open ${typeLabel}${title ? ': Live title' : ''}`,
                        ariaDescription: undefined
                    }
                });
            });
        }

        test(`${kind} enriches a recorded title without changing identity`, () => {
            const initial = getChatReferencePillPresentation(kind, '#123', undefined, 'Recorded title').entry;
            const resolved = getChatReferencePillPresentation(kind, '#123', 'Live title', 'Recorded title').entry;
            assert.deepStrictEqual(
                {
                    labels: [initial.label, resolved.label],
                    identity: [initial, resolved].map((entry) => ({
                        badge: entry.badge,
                        badgeBeforeLabel: entry.badgeBeforeLabel,
                        pillLabel: entry.pillLabel
                    })),
                    preserveLabelOnRefresh: [initial.preserveLabelOnRefresh, resolved.preserveLabelOnRefresh]
                },
                {
                    labels: ['Recorded title', 'Live title'],
                    identity: Array.from({ length: 2 }, () => ({
                        badge: '#123',
                        badgeBeforeLabel: true,
                        pillLabel: '#123'
                    })),
                    preserveLabelOnRefresh: [false, true]
                }
            );
        });

        test(`${kind} replaces a generic URL description with reference semantics`, () => {
            const url = `https://github.com/microsoft/vscode/${kind === 'pullRequest' ? 'pull' : 'issues'}/123`;
            const entry: Pick<IChatPillEntry, 'ariaLabel' | 'ariaDescription'> = { ariaDescription: url };
            Object.assign(entry, getChatReferencePillPresentation(kind, '#123', undefined, 'Recorded title').entry);

            assert.deepStrictEqual(
                { ariaLabel: entry.ariaLabel, ariaDescription: entry.ariaDescription },
                { ariaLabel: `Open ${typeLabel} #123: Recorded title`, ariaDescription: undefined }
            );
        });
    }

    test('keeps an empty compact pill row keyboard-accessible', async () => {
        const disposables = store.add(new DisposableStore());
        const row = disposables.add(new ChatPillsRow('ChatPills.test', { compact: true }));
        mainWindow.document.body.appendChild(row.element);
        disposables.add(toDisposable(() => row.element.remove()));
        let contextMenuRequests = 0;
        let contextMenuTarget: HTMLElement | undefined;
        disposables.add(
            row.onDidRequestContextMenu((target) => {
                contextMenuRequests++;
                contextMenuTarget = target;
            })
        );

        row.setEmpty(true, 'Configure Session Status Pills');
        const event = new mainWindow.KeyboardEvent('keydown', { bubbles: true });
        Object.defineProperty(event, 'keyCode', { value: 13 });
        row.content.dispatchEvent(event);
        row.restoreFocus(() => []);
        await timeout(0);
        const emptyState = {
            compact: row.element.classList.contains('compact'),
            role: row.content.getAttribute('role'),
            ariaLabel: row.content.getAttribute('aria-label'),
            ariaHasPopup: row.content.getAttribute('aria-haspopup'),
            tabIndex: row.content.tabIndex,
            contextMenuRequests,
            focused: mainWindow.document.activeElement === row.content,
            contextTarget: contextMenuTarget === row.content
        };
        const pill = mainWindow.document.createElement('button');
        row.content.appendChild(pill);
        row.setEmpty(false, '');
        row.restoreFocus(() => [pill]);
        await timeout(0);

        assert.deepStrictEqual(
            {
                emptyState,
                restored: {
                    role: row.content.getAttribute('role'),
                    ariaLabel: row.content.getAttribute('aria-label'),
                    ariaHasPopup: row.content.getAttribute('aria-haspopup'),
                    tabIndex: row.content.getAttribute('tabindex'),
                    pillFocused: mainWindow.document.activeElement === pill
                }
            },
            {
                emptyState: {
                    compact: true,
                    role: 'button',
                    ariaLabel: 'Configure Session Status Pills',
                    ariaHasPopup: 'menu',
                    tabIndex: 0,
                    contextMenuRequests: 1,
                    focused: true,
                    contextTarget: true
                },
                restored: { role: null, ariaLabel: null, ariaHasPopup: null, tabIndex: null, pillFocused: true }
            }
        );

        disposables.dispose();
    });

    test('shared image previews preserve intrinsic aspect ratio without a fixed-height surface', () => {
        const preview = createChatImageHoverContent(
            URI.file('/repo/design.png'),
            '/repo/design.png',
            new Uint8Array(),
            'test-preview',
            undefined,
            () => {},
            undefined,
            'Preview'
        );
        store.add(preview.disposable);
        mainWindow.document.body.appendChild(preview.element);
        store.add(toDisposable(() => preview.element.remove()));
        const imageContainer = preview.element.querySelector<HTMLElement>('.chat-image-hover-image-container')!;
        const image = preview.element.querySelector<HTMLImageElement>('.chat-image-hover-image')!;
        const caption = preview.element.querySelector<HTMLElement>('.chat-image-hover-location')!;
        const containerStyle = mainWindow.getComputedStyle(imageContainer);
        const imageStyle = mainWindow.getComputedStyle(image);
        const captionStyle = mainWindow.getComputedStyle(caption);
        const hoverStyle = mainWindow.getComputedStyle(preview.element);

        assert.deepStrictEqual(
            {
                contentDrivenHeight: containerStyle.height === imageStyle.height,
                fixedHeightRemoved: containerStyle.height !== '240px',
                captionElement: caption.tagName,
                captionUsesHoverForeground: captionStyle.color === hoverStyle.color,
                captionWraps: captionStyle.whiteSpace === 'normal' && captionStyle.overflowWrap === 'anywhere',
                imageMaxHeight: imageStyle.maxHeight,
                imageMinHeight: imageStyle.minHeight,
                imageObjectFit: imageStyle.objectFit
            },
            {
                contentDrivenHeight: true,
                fixedHeightRemoved: true,
                captionElement: 'DIV',
                captionUsesHoverForeground: true,
                captionWraps: true,
                imageMaxHeight: '350px',
                imageMinHeight: '0px',
                imageObjectFit: 'contain'
            }
        );
    });

    test('shared image previews show an image at once, and still report its load, when it is previewed again', async () => {
        const canvas = mainWindow.document.createElement('canvas');
        canvas.width = canvas.height = 16;
        const data = decodeBase64(canvas.toDataURL('image/png').split(',')[1]).buffer;
        const preview = () => {
            const loaded = new DeferredPromise<void>();
            const content = createChatImageHoverContent(
                URI.file('/repo/again.png'),
                '/repo/again.png',
                data,
                'test-preview-again',
                () => {
                    void loaded.complete();
                }
            );
            store.add(content.disposable);
            const image = content.element.querySelector<HTMLImageElement>('.chat-image-hover-image')!;
            return { image, loaded: loaded.p, sourceAtOnce: image.getAttribute('src') };
        };

        const first = preview();
        await first.loaded;
        const second = preview();
        await second.loaded;

        assert.deepStrictEqual(
            { firstSourceAtOnce: first.sourceAtOnce, secondSharesFirstSource: second.sourceAtOnce === first.image.src },
            { firstSourceAtOnce: null, secondSharesFirstSource: true }
        );
    });

    test('single resource pills retain hover-only actions and concise footer labels', async () => {
        const instantiationService = workbenchInstantiationService(undefined, store);
        const resourceLabels = store.add(instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));
        const runs: string[] = [];
        const copy = store.add(
            new Action('copy', 'Copy Path', undefined, true, () =>
                asPromise(() => {
                    runs.push('copy');
                })
            )
        );
        const relative = store.add(
            new Action('relative', 'Copy Relative Path', undefined, true, () =>
                asPromise(() => {
                    runs.push('relative');
                })
            )
        );
        const remove = withChatPillHoverLabel(
            store.add(
                new Action('remove', 'Remove design.png from Session', undefined, true, () =>
                    asPromise(() => {
                        runs.push('remove');
                    })
                )
            ),
            'Remove Reference'
        );
        const entry: IChatPillEntry = {
            id: 'design',
            label: 'design.png',
            resource: URI.file('/repo/design.png'),
            toolbarActions: [copy],
            hoverActions: [relative],
            promotedAction: remove,
            open: () => {}
        };
        const action = store.add(new Action('references', 'References'));
        const viewItem = store.add(
            instantiationService.createInstance(
                ChatResourcePillActionViewItem,
                action,
                {},
                constObservable(entry),
                resourceLabels
            )
        );
        const options = getResourcePillHoverOptions.call(viewItem);
        for (const action of options?.actions ?? []) {
            await action.run(mainWindow.document.body);
        }

        assert.deepStrictEqual(
            { labels: options?.actions?.map((action) => action.label), trapFocus: options?.trapFocus, runs },
            {
                labels: ['Copy Path', 'Copy Relative Path', 'Remove Reference'],
                trapFocus: true,
                runs: ['copy', 'relative', 'remove']
            }
        );
    });

    test('single resource pills leave hovering to the pill rather than their resource label', () => {
        const labelHovers: unknown[] = [];
        const previous = getBaseLayerHoverDelegate();
        setBaseLayerHoverDelegate({
            ...previous,
            setupManagedHover: (...args: Parameters<typeof previous.setupManagedHover>) => {
                if (args[1].closest('.monaco-icon-label')) {
                    labelHovers.push(args[2]);
                }
                return previous.setupManagedHover(...args);
            }
        });
        store.add(toDisposable(() => setBaseLayerHoverDelegate(previous)));
        const instantiationService = workbenchInstantiationService(undefined, store);
        const resourceLabels = store.add(instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));
        const entry: IChatPillEntry = {
            id: 'design',
            label: 'design.png',
            resource: URI.file('/repo/design.png'),
            tooltip: '/repo/design.png',
            open: () => {}
        };
        const action = store.add(new Action('artifacts', 'Artifacts'));
        const viewItem = store.add(
            instantiationService.createInstance(
                ChatResourcePillActionViewItem,
                action,
                {},
                constObservable(entry),
                resourceLabels
            )
        );
        const container = mainWindow.document.createElement('div');
        viewItem.render(container);

        assert.deepStrictEqual(
            { label: container.querySelector('.monaco-icon-label')?.textContent, labelHovers },
            { label: 'design.png', labelHovers: [] }
        );
    });

    function createVideoFileService(resource: URI) {
        const content = Promise.resolve<IFileContent>({
            resource,
            name: 'demo.mp4',
            value: VSBuffer.fromString('video'),
            etag: 'video-etag',
            mtime: 0,
            ctime: 0,
            size: 5,
            readonly: false,
            locked: false,
            executable: false
        });
        return { content, fileService: upcastPartial<IFileService>({ readFile: () => content }) };
    }

    test('previews videos muted and looping, reading reduced motion each time the hover opens, and releases them on close', async () => {
        const resource = URI.file('/repo/demo.mp4');
        const { content, fileService } = createVideoFileService(resource);
        const entry: IChatPillEntry = {
            id: 'demo',
            label: 'demo.mp4',
            ariaDescription: '~/repo/demo.mp4',
            videoPreview: { resource, mimeType: 'video/mp4' },
            open: () => {}
        };
        let motionReduced = false;
        // The pill caches its hover content, so the preference must be read when the hover opens, not when it is cached.
        const hover = getChatPillEntryHoverContents(entry, fileService, new WeakMap(), {
            isMotionReduced: () => motionReduced
        }) as { element: (token: CancellationToken) => HTMLElement };
        const playingOpen = store.add(new CancellationTokenSource());
        const playingElement = hover.element(playingOpen.token);
        motionReduced = true;
        const stillOpen = store.add(new CancellationTokenSource());
        const stillElement = hover.element(stillOpen.token);
        const still = createChatPillMediaPreview(entry, fileService, undefined, { isMotionReduced: () => true })!;
        await content;
        const describe = (element: HTMLElement) => {
            const video = element.querySelector('video');
            return (
                video && {
                    muted: video.muted,
                    loop: video.loop,
                    autoplay: video.autoplay,
                    controls: video.controls,
                    ariaLabel: video.getAttribute('aria-label'),
                    blobSource: video.src.startsWith('blob:'),
                    location: element.querySelector('.chat-image-hover-location')?.textContent
                }
            );
        };
        const playingVideo = {
            muted: true,
            loop: true,
            autoplay: true,
            controls: false,
            ariaLabel: 'Preview of demo.mp4',
            blobSource: true,
            location: '~/repo/demo.mp4'
        };
        const stillVideo = { ...playingVideo, autoplay: false, controls: true };
        const shown = [describe(playingElement), describe(stillElement)];
        const tabbableWhileShown = still.getTabbableElements?.().map((element) => element.tagName);
        playingOpen.cancel();
        stillOpen.cancel();
        store.add(still.disposable).dispose();

        assert.deepStrictEqual(
            {
                shown,
                tabbableWhileShown,
                tabbableAfterClose: still.getTabbableElements?.().length,
                sourceAfterClose: still.element.querySelector('video')?.hasAttribute('src')
            },
            {
                shown: [playingVideo, stillVideo],
                tabbableWhileShown: ['VIDEO'],
                tabbableAfterClose: 0,
                sourceAfterClose: false
            }
        );
    });

    test('cancels image reads when their hover closes or is cancelled', async () => {
        const tokens: (CancellationToken | undefined)[] = [];
        const resource = URI.file('/repo/design.png');
        const fileService = upcastPartial<IFileService>({
            readFile: (_resource, _options, token) => {
                tokens.push(token);
                return new Promise(() => {});
            }
        });
        const entry = {
            id: 'design',
            label: 'design.png',
            imagePreview: { resource, mimeType: 'image/png' },
            open: () => {}
        };
        const preview = createChatPillImagePreview(entry, fileService);
        store.add(preview.disposable).dispose();
        const cancellation = store.add(new CancellationTokenSource());
        store.add(createChatPillImagePreview(entry, fileService, cancellation.token).disposable);
        cancellation.cancel();
        store.add(createChatPillImagePreview(entry, fileService, CancellationToken.Cancelled).disposable);
        let completedToken: CancellationToken | undefined;
        const completedPreview = createChatPillImagePreview(
            entry,
            upcastPartial<IFileService>({
                readFile: (_resource, _options, token): Promise<IFileContent> =>
                    asPromise(() => {
                        completedToken = token;
                        return {
                            resource,
                            name: 'design.png',
                            value: VSBuffer.fromString('image'),
                            etag: 'image-etag',
                            mtime: 0,
                            ctime: 0,
                            size: 5,
                            readonly: false,
                            locked: false,
                            executable: false
                        };
                    })
            })
        );
        await timeout(0);
        const completedBeforeClose = completedToken?.isCancellationRequested;
        store.add(completedPreview.disposable).dispose();

        assert.deepStrictEqual(
            {
                pendingReads: tokens.map((token) => token?.isCancellationRequested),
                completedBeforeClose,
                completedAfterClose: completedToken?.isCancellationRequested
            },
            { pendingReads: [true, true], completedBeforeClose: false, completedAfterClose: true }
        );
    });

    test('uses the main DOM realm and target auxiliary window', () => {
        const disposables = store.add(new DisposableStore());
        const iframe = mainWindow.document.createElement('iframe');
        mainWindow.document.body.appendChild(iframe);
        disposables.add(toDisposable(() => iframe.remove()));
        const auxiliaryWindow = iframe.contentWindow!;
        ensureCodeWindow(auxiliaryWindow, 999);

        const row = disposables.add(
            new ChatPillsRow('ChatPills.auxiliaryWindowTest', { targetWindow: auxiliaryWindow })
        );
        auxiliaryWindow.document.body.appendChild(row.element);

        assert.deepStrictEqual(
            {
                contentDocument: row.content.ownerDocument === auxiliaryWindow.document,
                elementDocument: row.element.ownerDocument === auxiliaryWindow.document,
                contentUsesMainPrototype: Object.getPrototypeOf(row.content) === mainWindow.HTMLDivElement.prototype,
                elementUsesMainPrototype: Object.getPrototypeOf(row.element) === mainWindow.HTMLDivElement.prototype,
                windowId: getWindow(row.content).vscodeWindowId
            },
            {
                contentDocument: true,
                elementDocument: true,
                contentUsesMainPrototype: true,
                elementUsesMainPrototype: true,
                windowId: 999
            }
        );

        disposables.dispose();
    });

    for (const scope of ['row', 'pill'] as const) {
        test(`compact ${scope}s collapse pill details while retaining icons`, () => {
            const disposables = store.add(new DisposableStore());
            const row = disposables.add(new ChatPillsRow('ChatPills.compactTest', { compact: scope === 'row' }));
            mainWindow.document.body.appendChild(row.element);
            disposables.add(toDisposable(() => row.element.remove()));

            const button = mainWindow.document.createElement('button');
            button.className = 'monaco-button chat-pill-button chat-resource-pill-button';
            const item = mainWindow.document.createElement('div');
            item.className = 'chat-pill-item';
            button.classList.toggle('compact', scope === 'pill');
            const icon = mainWindow.document.createElement('span');
            icon.className = 'chat-pill-icon';
            const label = mainWindow.document.createElement('span');
            label.className = 'chat-pill-label';
            const counter = mainWindow.document.createElement('div');
            counter.className = 'monaco-animated-counter';
            const chevron = mainWindow.document.createElement('span');
            chevron.className = 'chat-pill-chevron';
            const resourceIcon = mainWindow.document.createElement('span');
            resourceIcon.className = 'chat-resource-pill-compact-icon';
            const resourceName = mainWindow.document.createElement('span');
            resourceName.className = 'monaco-icon-label';
            button.append(icon, label, counter, chevron, resourceIcon, resourceName);
            item.appendChild(button);
            row.content.appendChild(item);

            const compactState = {
                iconVisible: mainWindow.getComputedStyle(icon).display !== 'none',
                labelVisible: mainWindow.getComputedStyle(label).display !== 'none',
                counterVisible: mainWindow.getComputedStyle(counter).display !== 'none',
                chevronVisible: mainWindow.getComputedStyle(chevron).display !== 'none',
                resourceIconVisible: mainWindow.getComputedStyle(resourceIcon).display !== 'none',
                resourceNameVisible: mainWindow.getComputedStyle(resourceName).display !== 'none'
            };
            row.element.classList.remove('compact');
            button.classList.remove('compact');

            assert.deepStrictEqual(
                {
                    compactState,
                    expandedResourceIconVisible: mainWindow.getComputedStyle(resourceIcon).display !== 'none'
                },
                {
                    compactState: {
                        iconVisible: true,
                        labelVisible: false,
                        counterVisible: false,
                        chevronVisible: false,
                        resourceIconVisible: true,
                        resourceNameVisible: false
                    },
                    expandedResourceIconVisible: false
                }
            );

            disposables.dispose();
        });
    }

    function createResponsiveRow(compact: ChatPillsCompactMode = 'auto') {
        const disposables = store.add(new DisposableStore());
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const container = mainWindow.document.createElement('div');
        container.className = 'monaco-workbench';
        container.style.position = 'relative';
        container.style.width = '1000px';
        container.style.setProperty('--vscode-spacing-size20', '2px');
        container.style.setProperty('--vscode-spacing-size40', '4px');
        container.style.setProperty('--vscode-spacing-size60', '6px');
        container.style.setProperty('--vscode-spacing-size160', '16px');
        mainWindow.document.body.appendChild(container);
        disposables.add(toDisposable(() => container.remove()));
        const row = disposables.add(new ChatPillsRow('ChatPills.responsiveTest', { compact }));
        container.appendChild(row.element);
        const actions = ['Changes to Files', 'Pull Requests', 'Recorded Artifacts', 'Active Subagents'].map(
            (label, index) => disposables.add(new Action(`pill-${index}`, label, 'codicon codicon-file'))
        );
        const initialPills: readonly IChatPill[] = actions.map((action) => ({ action }));
        const pills = observableValue('ChatPills.responsive.pills', initialPills);
        const widget = disposables.add(instantiationService.createInstance(ChatPillsWidget, { pills }, undefined));
        row.content.appendChild(widget.element);
        row.observe(widget.element, () => widget.getPillElements());
        const items = () => widget.getPillElements();
        const collapsed = () => items().flatMap((item, index) => (item.classList.contains('compact') ? [index] : []));
        const labelsVisible = () =>
            [...widget.element.querySelectorAll('.chat-pill-label')].map(
                (label) => mainWindow.getComputedStyle(label).display !== 'none'
            );
        const resize = (width: number) => {
            container.style.width = `${width}px`;
            row.layout();
            return collapsed();
        };
        const widthWithCollapsed = (count: number) => {
            const allItems = items();
            for (let index = 0; index < allItems.length; index++) {
                allItems[index].classList.toggle('compact', index >= allItems.length - count);
            }
            // Keep the below-threshold probes outside the row's one-pixel overflow tolerance.
            return Math.floor(widget.element.getBoundingClientRect().width);
        };
        return { row, widget, actions, pills, initialPills, collapsed, labelsVisible, resize, widthWithCollapsed };
    }

    // The fonts of WebKit on Linux (Playwright's port) measure the labels wider, so one more pill collapses than in
    // Chromium and WebKit on macOS
    const testUnlessLinuxWebKit = isLinuxWebKit ? test.skip : test;

    testUnlessLinuxWebKit(
        'automatic compact mode collapses only the necessary trailing pills and restores them as space returns',
        () => {
            const harness = createResponsiveRow();
            const widths = [0, 1, 2, 3, 4].map((count) => harness.widthWithCollapsed(count));
            const buttons = harness.widget.getPillElements();
            buttons[2].focus();
            const ariaLabels = buttons.map((button) => button.getAttribute('aria-label'));
            const shrinking = widths.flatMap((width, count) =>
                count < 4 ? [harness.resize(width), harness.resize(width - 2)] : [harness.resize(width)]
            );
            const growing = [...widths].reverse().map((width) => harness.resize(width));
            harness.row.layout();

            assert.deepStrictEqual(
                {
                    shrinking,
                    growing,
                    restored: harness.collapsed(),
                    labelsVisible: harness.labelsVisible(),
                    buttonsPreserved: buttons.every(
                        (button, index) => button === harness.widget.getPillElements()[index]
                    ),
                    focusPreserved: mainWindow.document.activeElement === buttons[2],
                    ariaLabels,
                    ariaLabelsPreserved: buttons.every(
                        (button, index) => button.getAttribute('aria-label') === ariaLabels[index]
                    )
                },
                {
                    shrinking: [[], [3], [3], [2, 3], [2, 3], [1, 2, 3], [1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3]],
                    growing: [[0, 1, 2, 3], [1, 2, 3], [2, 3], [3], []],
                    restored: [],
                    labelsVisible: [true, true, true, true],
                    buttonsPreserved: true,
                    focusPreserved: true,
                    ariaLabels: harness.actions.map((action) => action.label),
                    ariaLabelsPreserved: true
                }
            );
        }
    );

    testUnlessLinuxWebKit('automatic compact mode recomputes on label and membership changes', async () => {
        const harness = createResponsiveRow();
        const width = harness.widthWithCollapsed(1);
        harness.resize(width);
        const initial = harness.collapsed();
        const originalLabel = harness.actions[0].label;
        harness.actions[0].label =
            'A much longer changes label that cannot fit even when all the other pills are collapsed to their icons';
        await timeout(0);
        const longLabel = harness.collapsed();
        harness.actions[0].label = originalLabel;
        harness.row.layout();
        const shortLabel = harness.collapsed();
        harness.pills.set(harness.initialPills.slice(0, 3), undefined);
        await timeout(0);
        const removed = harness.collapsed();
        harness.pills.set(harness.initialPills, undefined);
        harness.row.layout();
        const added = harness.collapsed();
        harness.pills.set([], undefined);
        harness.row.layout();

        assert.deepStrictEqual(
            { initial, longLabel, shortLabel, removed, added, empty: harness.collapsed() },
            { initial: [3], longLabel: [0, 1, 2, 3], shortLabel: [3], removed: [], added: [3], empty: [] }
        );
    });

    test('automatic compact mode scrolls only after every pill has collapsed', () => {
        const harness = createResponsiveRow();
        const compactWidth = harness.widthWithCollapsed(4);
        harness.resize(compactWidth);
        const fits = harness.row.content.scrollWidth <= harness.row.content.clientWidth + 1;
        harness.resize(compactWidth - 20);
        const overflow = harness.row.content.scrollWidth > harness.row.content.clientWidth + 1;
        const labelsVisible = harness.labelsVisible();
        const buttons = harness.widget.getPillElements();
        const lastButton = buttons.at(-1)!;
        lastButton.focus();
        const scrollLeft = harness.row.content.scrollLeft;
        const focusedLastPill = mainWindow.document.activeElement === lastButton;
        const lastPillVisible =
            lastButton.getBoundingClientRect().right <= harness.row.content.getBoundingClientRect().right + 1;
        harness.row.layout();
        const scrollPreserved = harness.row.content.scrollLeft === scrollLeft;
        buttons[0].focus();

        assert.deepStrictEqual(
            {
                fits,
                overflow,
                collapsed: harness.collapsed(),
                labelsVisible,
                focusedLastPill,
                lastPillVisible,
                scrolledToLastPill: scrollLeft > 0,
                scrollPreserved,
                scrolledBackToFirstPill:
                    harness.row.content.scrollLeft === 0 && mainWindow.document.activeElement === buttons[0]
            },
            {
                fits: true,
                overflow: true,
                collapsed: [0, 1, 2, 3],
                labelsVisible: [false, false, false, false],
                focusedLastPill: true,
                lastPillVisible: true,
                scrolledToLastPill: true,
                scrollPreserved: true,
                scrolledBackToFirstPill: true
            }
        );
    });

    for (const compact of [false, true, 'auto'] as const) {
        test(`overflow fades follow scrolling and resizing in compact mode ${compact}`, () => {
            const harness = createResponsiveRow(compact);
            const fades = () => ({
                left: harness.row.element.classList.contains('can-scroll-left'),
                right: harness.row.element.classList.contains('can-scroll-right'),
                masked: mainWindow.getComputedStyle(harness.row.content).maskImage !== 'none'
            });
            const initial = fades();
            harness.resize(20);
            const start = fades();
            harness.row.content.scrollLeft = 10;
            harness.row.scanDomNode();
            const middle = fades();
            harness.row.content.scrollLeft = harness.row.content.scrollWidth;
            harness.row.scanDomNode();
            const end = fades();
            harness.resize(1000);

            assert.deepStrictEqual(
                { initial, start, middle, end, resized: fades() },
                {
                    initial: { left: false, right: false, masked: false },
                    start: { left: false, right: true, masked: true },
                    middle: { left: true, right: true, masked: true },
                    end: { left: true, right: false, masked: true },
                    resized: { left: false, right: false, masked: false }
                }
            );
        });
    }

    function dispatchTouch(target: HTMLElement, type: 'touchstart' | 'touchmove' | 'touchend', pageX: number) {
        const touch = { identifier: 1, target, pageX, pageY: 10 };
        const list = (items: readonly (typeof touch)[]) =>
            Object.assign([...items], { item: (index: number) => items[index] ?? null });
        const activeTouches = list(type === 'touchend' ? [] : [touch]);
        target.dispatchEvent(
            Object.assign(new mainWindow.Event(type, { bubbles: true, cancelable: true }), {
                touches: activeTouches,
                targetTouches: activeTouches,
                changedTouches: list([touch])
            })
        );
    }

    for (const empty of [false, true]) {
        test(`long presses request the pill menu for an ${empty ? 'empty' : 'occupied'} row`, () => {
            const touchDevice = sinon.stub(Gesture, 'isTouchDevice').returns(true);
            const clock = sinon.useFakeTimers({ toFake: ['Date'] });
            store.add(toDisposable(() => touchDevice.restore()));
            store.add(toDisposable(() => clock.restore()));
            const harness = createResponsiveRow(false);
            if (empty) {
                harness.pills.set([], undefined);
                harness.row.setEmpty(true, 'Configure Session Status Pills');
            }
            const target = empty ? harness.row.content : harness.widget.getPillElements()[0];
            const anchors: HTMLElement[] = [];
            store.add(harness.row.onDidRequestContextMenu((anchor) => anchors.push(anchor)));

            dispatchTouch(target, 'touchstart', 100);
            clock.tick(1000);
            dispatchTouch(target, 'touchend', 100);

            assert.deepStrictEqual(anchors, [target]);
        });
    }

    for (const { compact, width } of [
        { compact: false, width: 320 },
        { compact: false, width: 390 },
        { compact: true, width: 60 },
        { compact: 'auto', width: 60 }
    ] as const) {
        test(`touch swipes scroll pills without activating them at width ${width} in compact mode ${compact}`, () => {
            const touchDevice = sinon.stub(Gesture, 'isTouchDevice').returns(true);
            store.add(toDisposable(() => touchDevice.restore()));
            const harness = createResponsiveRow(compact);
            harness.row.element.style.setProperty('--vscode-codiconFontSize-compact', '12px');
            harness.row.element.style.setProperty('--vscode-strokeThickness', '1px');
            harness.actions[0].label = 'Changes to Files in a Repository with a Long Name';
            harness.resize(width);
            let activations = 0;
            harness.actions[0].run = () =>
                asPromise(() => {
                    activations++;
                });
            const button = harness.widget.getPillElements()[0];
            const maximumScrollLeft = harness.row.content.scrollWidth - harness.row.content.clientWidth;

            dispatchTouch(button, 'touchstart', 200);
            dispatchTouch(button, 'touchmove', 120);
            const forward = harness.row.content.scrollLeft;
            dispatchTouch(button, 'touchend', 120);
            dispatchTouch(button, 'touchstart', 120);
            dispatchTouch(button, 'touchmove', 300);
            const backward = harness.row.content.scrollLeft;
            dispatchTouch(button, 'touchend', 300);
            const activatedBySwipe = activations;
            dispatchTouch(button, 'touchstart', 200);
            dispatchTouch(button, 'touchend', 200);

            assert.deepStrictEqual(
                { overflows: maximumScrollLeft > 0, forward, backward, activatedBySwipe, activatedByTap: activations },
                {
                    overflows: true,
                    forward: Math.min(80, maximumScrollLeft),
                    backward: 0,
                    activatedBySwipe: 0,
                    activatedByTap: 1
                }
            );
        });
    }

    test('overflow fades replace native scroll shadows', () => {
        const harness = createResponsiveRow(false);
        harness.resize(200);
        harness.row.content.scrollLeft = 10;
        harness.row.scanDomNode();

        assert.deepStrictEqual(
            {
                left: harness.row.element.classList.contains('can-scroll-left'),
                right: harness.row.element.classList.contains('can-scroll-right'),
                masked: mainWindow.getComputedStyle(harness.row.content).maskImage !== 'none',
                nativeShadows: harness.row.element.querySelectorAll(':scope > .shadow').length
            },
            { left: true, right: true, masked: true, nativeShadows: 0 }
        );
    });

    test('overflow fades follow keyboard focus without changing accessible labels', async () => {
        const harness = createResponsiveRow(false);
        const buttons = harness.widget.getPillElements();
        const labels = buttons.map((button) => button.getAttribute('aria-label'));
        harness.resize(200);
        const scrolledToEnd = Event.toPromise(
            Event.filter(
                harness.row.onDidChangeLayout,
                () =>
                    harness.row.element.classList.contains('can-scroll-left') &&
                    !harness.row.element.classList.contains('can-scroll-right')
            )
        );
        buttons.at(-1)!.focus();
        await scrolledToEnd;
        const end = {
            focused: mainWindow.document.activeElement === buttons.at(-1),
            left: harness.row.element.classList.contains('can-scroll-left'),
            right: harness.row.element.classList.contains('can-scroll-right'),
            visible:
                buttons.at(-1)!.getBoundingClientRect().right <= harness.row.content.getBoundingClientRect().right + 1
        };
        const scrolledToStart = Event.toPromise(
            Event.filter(
                harness.row.onDidChangeLayout,
                () =>
                    !harness.row.element.classList.contains('can-scroll-left') &&
                    harness.row.element.classList.contains('can-scroll-right')
            )
        );
        buttons[0].focus();
        await scrolledToStart;

        assert.deepStrictEqual(
            {
                end,
                start: {
                    focused: mainWindow.document.activeElement === buttons[0],
                    left: harness.row.element.classList.contains('can-scroll-left'),
                    right: harness.row.element.classList.contains('can-scroll-right')
                },
                labelsPreserved: buttons.every((button, index) => button.getAttribute('aria-label') === labels[index])
            },
            {
                end: { focused: true, left: true, right: false, visible: true },
                start: { focused: true, left: false, right: true },
                labelsPreserved: true
            }
        );
    });

    test('overflow fades tolerate fractional scroll positions at either edge', () => {
        const harness = createResponsiveRow(false);
        harness.resize(200);
        harness.row.content.scrollLeft = 0.5;
        harness.row.scanDomNode();
        const start = {
            left: harness.row.element.classList.contains('can-scroll-left'),
            right: harness.row.element.classList.contains('can-scroll-right')
        };
        harness.row.content.scrollLeft = harness.row.content.scrollWidth - harness.row.content.clientWidth - 0.5;
        harness.row.scanDomNode();

        assert.deepStrictEqual(
            {
                start,
                end: {
                    left: harness.row.element.classList.contains('can-scroll-left'),
                    right: harness.row.element.classList.contains('can-scroll-right')
                }
            },
            { start: { left: false, right: true }, end: { left: true, right: false } }
        );
    });

    test('overflow fades clear when content is removed or the row has no width', () => {
        const harness = createResponsiveRow(false);
        harness.resize(60);
        harness.pills.set([], undefined);
        harness.row.layout();
        const empty = harness.row.element.classList.contains('can-scroll-right');
        harness.pills.set(harness.initialPills, undefined);
        harness.row.layout();
        const restored = harness.row.element.classList.contains('can-scroll-right');
        harness.resize(0);

        assert.deepStrictEqual(
            {
                empty,
                restored,
                zeroWidth: {
                    left: harness.row.element.classList.contains('can-scroll-left'),
                    right: harness.row.element.classList.contains('can-scroll-right')
                }
            },
            { empty: false, restored: true, zeroWidth: { left: false, right: false } }
        );
    });

    for (const theme of ['hc-black', 'hc-light']) {
        test(`overflow fades preserve contrast in ${theme}`, () => {
            const harness = createResponsiveRow(false);
            harness.resize(60);
            harness.row.content.scrollLeft = 10;
            harness.row.scanDomNode();
            harness.row.element.parentElement!.classList.add(theme);

            assert.deepStrictEqual(
                {
                    left: harness.row.element.classList.contains('can-scroll-left'),
                    right: harness.row.element.classList.contains('can-scroll-right'),
                    mask: mainWindow.getComputedStyle(harness.row.content).maskImage
                },
                { left: true, right: true, mask: 'none' }
            );
        });
    }

    for (const compact of [false, true]) {
        test(`fixed compact mode ${compact} is unaffected by available width`, () => {
            const harness = createResponsiveRow(compact);
            const narrow = harness.resize(40);
            const narrowLabels = harness.labelsVisible();
            const wide = harness.resize(1000);

            assert.deepStrictEqual(
                { narrow, narrowLabels, wide, wideLabels: harness.labelsVisible() },
                { narrow: [], narrowLabels: Array(4).fill(!compact), wide: [], wideLabels: Array(4).fill(!compact) }
            );
        });
    }

    test('preserves existing pill DOM when membership changes', () => {
        const disposables = store.add(new DisposableStore());
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const firstPill: IChatPill = { action: disposables.add(new Action('first', 'First')) };
        const secondPill: IChatPill = { action: disposables.add(new Action('second', 'Second')) };
        const pills = observableValue<readonly IChatPill[]>('chatPills.membership', [firstPill]);
        const widget = disposables.add(instantiationService.createInstance(ChatPillsWidget, { pills }, undefined));
        mainWindow.document.body.appendChild(widget.element);
        disposables.add(toDisposable(() => widget.element.remove()));
        const firstButton = widget.getPillElements()[0];
        firstButton.focus();

        pills.set([firstPill, secondPill], undefined);
        const afterAdd = widget.getPillElements();
        const focusPreservedAfterAdd = mainWindow.document.activeElement === firstButton;
        pills.set([secondPill], undefined);
        const afterRemove = widget.getPillElements();

        assert.deepStrictEqual(
            {
                afterAddCount: afterAdd.length,
                firstPreservedAfterAdd: afterAdd[0] === firstButton,
                focusPreservedAfterAdd,
                afterRemoveCount: afterRemove.length,
                remainingTabIndex: afterRemove[0].tabIndex,
                focusMovedAfterRemove: mainWindow.document.activeElement === afterRemove[0]
            },
            {
                afterAddCount: 2,
                firstPreservedAfterAdd: true,
                focusPreservedAfterAdd: true,
                afterRemoveCount: 1,
                remainingTabIndex: 0,
                focusMovedAfterRemove: true
            }
        );

        disposables.dispose();
    });
});
