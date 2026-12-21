// @vitest-environment happy-dom
import { act } from 'react';
import { it, expect, vi } from 'vitest';
import { pick } from 'es-toolkit/compat';
import { createRoot } from 'react-dom/client';
import { Dialog } from '@base-ui/react/dialog';
import * as timers from 'node:timers/promises';
import { connectView, renderPage, stubFetch, sourceResponse, manifestResponse, unmountPage } from './solution-fixture';

function stubHome() {
    stubFetch((url) =>
        url.endsWith('/views.json')
            ? manifestResponse([{ path: 'home.jsx', route: '/home' }])
            : sourceResponse('export default function Home() { return null; }')
    );
}

function scrollGeometry(scrollbars: string) {
    const html = document.documentElement;
    const { body } = document;
    const original = { html: html.style.cssText, body: body.style.cssText, top: html.scrollTop, left: html.scrollLeft };

    // Supply browser geometry without replacing the document's real lock or message channel.
    const width = window.innerWidth - (scrollbars === 'inset' ? 16 : 0);
    vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(body, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(html, 'scrollHeight', 'get').mockReturnValue(window.innerHeight * 2);

    // Exercise the compensation fallback when stable scrollbar gutters are unavailable.
    vi.spyOn(CSS, 'supports').mockReturnValue(false);
    return {
        html,
        body,
        async [Symbol.asyncDispose]() {
            await unmountPage();

            // Base UI releases its shared scroll lock on the next task.
            await vi.waitFor(() => expect(body.style.overflowY).toBe('scroll'));
            html.style.cssText = original.html;
            body.style.cssText = original.body;
            html.scrollTop = original.top;
            html.scrollLeft = original.left;
        }
    };
}

function setScrollPosition({ html, body }: ReturnType<typeof scrollGeometry>) {
    html.style.paddingRight = '7px';
    html.style.overscrollBehaviorY = 'contain';
    body.style.paddingRight = '11px';
    body.style.overscrollBehaviorY = 'auto';
    body.style.overflowX = 'auto';
    body.style.overflowY = 'scroll';
    html.scrollTop = 320;
    html.scrollLeft = 24;
    return { html, body, initialHtml: html.style.cssText, initialBody: body.style.cssText };
}

type ScrollState = ReturnType<typeof setScrollPosition>;

async function modalFrame() {
    const output = await renderPage('/home');
    const port = await connectView(output);
    const frame = output.querySelector('iframe');

    if (!frame) throw new Error('Missing isolated frame');
    const parent = frame.parentElement;
    if (!parent) throw new Error('Missing frame container');
    // Happy DOM lacks native top-layer promotion; keep the real mounted frame and document.
    Object.assign(frame, { showPopover: vi.fn<() => void>(), hidePopover: vi.fn<() => void>() });
    return { frame, output, parent, port };
}

function observeLayout({ frame, parent, output, port }: Awaited<ReturnType<typeof modalFrame>>) {
    const bounds = vi.spyOn(parent, 'getBoundingClientRect').mockReturnValue(new DOMRect(280, -160, 1040, 1600));
    const layout = vi.fn<(message: unknown) => void>();
    port.on('message', layout);
    const frameDocument = frame.contentDocument;
    const frameWindow = frame.contentWindow;
    const source = frame.srcdoc;
    const sibling = output.querySelector<HTMLElement>('[data-path]');

    if (!sibling) throw new Error('Missing host navigation');
    const initialInert = sibling.inert;
    return { frame, parent, output, port, bounds, layout, frameDocument, frameWindow, source, sibling, initialInert };
}

type Layout = ReturnType<typeof observeLayout>;

function expectSameFrame({ output, frame, parent, frameDocument, frameWindow, source }: Layout) {
    expect(output.querySelector('iframe')).toBe(frame);
    expect(frame.parentElement).toBe(parent);
    expect(frame.contentDocument).toBe(frameDocument);
    expect(frame.contentWindow).toBe(frameWindow);
    expect(frame.srcdoc).toBe(source);
}

async function openModal(view: Layout, { html, body }: ScrollState) {
    const { port, frame, sibling } = view;
    await act(async () => port.postMessage({ type: 'modal', open: true }));
    await vi.waitFor(() => expect(body.style.overflowY).toBe('hidden'));
    expect(frame.getAttribute('popover')).toBe('manual');
    expect(sibling.inert).toBe(true);
    expect(html.style.overscrollBehaviorY).toBe('none');
    expect(body.style.overscrollBehaviorY).toBe('none');
    expectSameFrame(view);
}

async function resizeModal({ bounds, layout }: Layout) {
    await vi.waitFor(() =>
        expect(layout).toHaveBeenCalledWith({
            type: 'modal-layout',
            bounds: pick(new DOMRect(280, -160, 1040), ['x', 'y', 'width'])
        })
    );
    bounds.mockReturnValue(new DOMRect(240, -160, 800, 1600));
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() =>
        expect(layout).toHaveBeenCalledWith({
            type: 'modal-layout',
            bounds: pick(new DOMRect(240, -160, 800), ['x', 'y', 'width'])
        })
    );
}

async function expectRestored(
    { body, html, initialBody, initialHtml }: ScrollState,
    { sibling, initialInert }: Layout
) {
    await vi.waitFor(() => {
        expect(body.style.cssText).toBe(initialBody);
        expect(html.style.cssText).toBe(initialHtml);
    });
    expect(sibling.inert).toBe(initialInert);
    expect(html.scrollTop).toBe(320);
    expect(html.scrollLeft).toBe(24);
}

async function closeModal(view: Layout, state: ScrollState) {
    const { port, frame, layout } = view;
    // Closing the sandbox modal must not restart the View or leave host scrolling disabled.
    await act(async () => port.postMessage({ type: 'modal', open: false }));
    await expectRestored(state, view);
    expectSameFrame(view);
    expect(frame.hasAttribute('popover')).toBe(false);
    await vi.waitFor(() => expect(layout).toHaveBeenCalledWith({ type: 'modal-layout', bounds: null }));
}

it.each(['overlay', 'inset'])(
    'keeps the live View in place through modal open, close, and unmount with %s scrollbars',
    async (scrollbars) => {
        // Arrange
        stubHome();
        await using geometry = scrollGeometry(scrollbars);
        const state = setScrollPosition(geometry);
        const view = observeLayout(await modalFrame());

        // Act
        await openModal(view, state);
        await resizeModal(view);
        await closeModal(view, state);

        // A second opening followed by route teardown must release the same document ownership.
        await openModal(view, state);
        await unmountPage();
        await expectRestored(state, view);
    }
);

function dialogOverlay() {
    const html = document.documentElement;
    const { body } = document;
    const originalHtml = html.getAttribute('style');
    const originalBody = body.getAttribute('style');
    const dialogContainer = document.createElement('section');
    body.append(dialogContainer);
    const dialogRoot = createRoot(dialogContainer);
    let dialogMounted = true;
    return {
        html,
        body,
        dialogRoot,
        unmount: async () => {
            await act(async () => dialogRoot.unmount());
            dialogMounted = false;
        },
        async [Symbol.asyncDispose]() {
            if (dialogMounted) await act(async () => dialogRoot.unmount());
            dialogContainer.remove();

            if (originalHtml === null) html.removeAttribute('style');
            else html.setAttribute('style', originalHtml);

            if (originalBody === null) body.removeAttribute('style');
            else body.setAttribute('style', originalBody);
        }
    };
}

async function openOverlays({ body, dialogRoot }: ReturnType<typeof dialogOverlay>) {
    const { port } = await modalFrame();
    await act(async () => port.postMessage({ type: 'modal', open: true }));
    await vi.waitFor(() => expect(body.style.overflowY).toBe('hidden'));
    await act(async () =>
        dialogRoot.render(
            <Dialog.Root open>
                <Dialog.Portal>
                    <Dialog.Popup>
                        <Dialog.Title>Preview</Dialog.Title>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        )
    );
}

async function releaseOverlays(first: string, dialog: ReturnType<typeof dialogOverlay>) {
    const { html, body } = dialog;
    // Exercise both ownership orders, including a View disappearing while its modal is active.
    const [releaseFirst, releaseLast] =
        first === 'view' ? [unmountPage, dialog.unmount] : [dialog.unmount, unmountPage];
    await releaseFirst();

    await timers.setTimeout(20);
    expect(body.style.overflowY).toBe('hidden');
    expect(html.style.scrollbarGutter).toBe('stable both-edges');

    await releaseLast();
}

it.each(['view', 'dialog'])('keeps scrolling locked until both overlays release, %s unmounts first', async (first) => {
    // Arrange
    stubHome();
    await using dialog = dialogOverlay();
    const { html, body } = dialog;
    html.style.scrollbarGutter = 'stable both-edges';
    const initialHtml = html.style.cssText;
    const initialBody = body.style.cssText;

    // Act
    await openOverlays(dialog);
    await releaseOverlays(first, dialog);

    // Assert
    await vi.waitFor(() => {
        expect(body.style.cssText).toBe(initialBody);
        expect(html.style.cssText).toBe(initialHtml);
    });
});
