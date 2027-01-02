import { afterAll, expect, mock, test, vi } from 'bun:test';

import { Window } from 'happy-dom';

import { Emitter } from '@/base/common/event.js';

const window = new Window();
vi.stubGlobal('window', window);
vi.stubGlobal('document', window.document);
vi.stubGlobal('HTMLElement', window.HTMLElement);
vi.stubGlobal('MouseEvent', window.MouseEvent);
vi.stubGlobal('customElements', window.customElements);
afterAll(() => {
    vi.unstubAllGlobals();
    window.close();
});

const { setARIAContainer } = await import('@/ui/base/aria/aria.js');
const { TerminalInitialHintContribution } =
    await import('@/workbench/contrib/terminalContrib/inlineHint/browser/terminal.initialHint.contribution.js');

function openTerminal({ suggestions = true, verbose = true } = {}) {
    document.body.replaceChildren();
    setARIAContainer(document.body);
    const start = new Emitter<void>();
    const change = new Emitter<void>();
    const move = new Emitter<void>();
    const focus = new Emitter<void>();
    const key = new Emitter<void>();
    const settings = new Emitter<void>();
    const detection = {
        commands: [],
        promptInputModel: { value: '', onDidStartInput: start.event, onDidChangeInput: change.event }
    };
    const instance = { shellLaunchConfig: {}, capabilities: { get: () => detection }, onDidFocus: focus.event };
    const config = {
        getValue: (id: string) =>
            id === 'terminal.integrated.initialHint' ||
            (verbose && id === 'accessibility.verbosity.terminal') ||
            (suggestions && id === 'terminal.integrated.suggest.enabled'),
        onDidChangeConfiguration: settings.event
    };
    const executeCommand = mock(async () => {});
    const lookupKeybinding = () => ({
        getLabel: () => 'Ctrl+Space',
        getAriaLabel: () => 'Control+Space',
        getChords: () => [{ ctrlKey: true, keyLabel: 'Space' }]
    });
    const createInstance = mock(
        (Widget, dismiss) => new Widget(dismiss, { executeCommand }, config, {}, { lookupKeybinding })
    );
    const contribution = new TerminalInitialHintContribution({ instance }, config, { createInstance }, { config: {} });
    const active = { cursorX: 0, cursorY: 1, baseY: 0 };
    const registerMarker = mock(() => ({ line: active.cursorY, dispose: mock() }));
    const registerDecoration = mock(({ marker }) => {
        const element = document.body.appendChild(document.createElement('div'));
        const render = new Emitter<HTMLElement>();
        return { marker, element, render, onRender: render.event, dispose: () => element.remove() };
    });
    const raw = {
        cols: 80,
        buffer: { active },
        onKey: key.event,
        onCursorMove: move.event,
        registerMarker,
        registerDecoration
    };
    contribution.xtermOpen({ raw, isFocused: true, getFont: () => undefined });
    start.fire();
    expect(registerMarker).not.toHaveBeenCalled();
    active.cursorX = 8;
    move.fire();
    const first = registerDecoration.mock.results[0].value;
    const aria = document.querySelector('.monaco-aria-container')!;
    return {
        first,
        aria,
        active,
        move,
        focus,
        change,
        key,
        detection,
        registerMarker,
        registerDecoration,
        createInstance,
        executeCommand,
        listeners: [start, change, move, focus, key, settings],
        setVerbosity(value: boolean) {
            verbose = value;
        }
    };
}

test('disabled suggestions leave no decoration or announcement', () => {
    // Arrange
    const { first, move, aria } = openTerminal({ suggestions: false });

    // Act
    first.render.fire(first.element);
    move.fire();

    // Assert
    expect(first.element.childElementCount).toBe(0);
    expect(aria.textContent).toBe('');
    expect(first.marker.dispose).toHaveBeenCalledTimes(1);
    expect(move.hasListeners()).toBe(false);
});

test.each([true, false])('terminal verbosity on creation and refocus: %s', (verbose) => {
    // Arrange
    const { first, aria, focus, key, setVerbosity } = openTerminal({ verbose });

    // Act
    first.render.fire(first.element);
    const initial = aria.textContent;
    aria.querySelectorAll('.monaco-status').forEach((node) => (node.textContent = ''));
    setVerbosity(!verbose);
    focus.fire();
    const refocused = aria.textContent;
    key.fire();

    // Assert
    expect(verbose ? initial : refocused).toContain('Control+Space');
    expect(verbose ? initial : refocused).toContain('terminal.integrated.initialHint');
    expect(verbose ? refocused : initial).toBe('');
});

test.each(['click', 'typing'])('cursor moves reuse the suggestion until dismissal by %s', (mode) => {
    // Arrange
    const {
        first,
        active,
        move,
        change,
        detection,
        registerMarker,
        registerDecoration,
        createInstance,
        executeCommand,
        listeners,
        aria
    } = openTerminal();
    first.render.fire(first.element);
    const hint = first.element.firstElementChild;
    aria.querySelectorAll('.monaco-status').forEach((node) => (node.textContent = ''));

    // Act
    move.fire();
    active.cursorX = 16;
    move.fire();
    const second = registerDecoration.mock.results[1].value;
    second.render.fire(second.element);

    // Assert
    expect(registerMarker).toHaveBeenCalledTimes(2);
    expect(first.marker.dispose).toHaveBeenCalledTimes(1);
    expect(first.render.hasListeners()).toBe(false);
    expect(createInstance).toHaveBeenCalledTimes(1);
    expect(second.element.firstElementChild).toBe(hint);
    expect(second.element.style.width).toBe('80%');
    expect(aria.textContent).toBe('');
    if (mode === 'click') {
        hint.querySelector('a').click();
        expect(executeCommand).toHaveBeenCalledWith('workbench.action.terminal.triggerSuggest');
    } else {
        detection.promptInputModel.value = 'ls';
        change.fire();
        expect(executeCommand).not.toHaveBeenCalled();
    }
    expect(hint.isConnected).toBe(false);
    expect(second.marker.dispose).toHaveBeenCalledTimes(1);
    for (const emitter of [...listeners, second.render]) {
        expect(emitter.hasListeners()).toBe(false);
    }
});
