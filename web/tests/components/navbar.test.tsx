// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { withMounted } from '@web/tests/render';
import { act } from 'react';
import { Route, Routes, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import NotFound from '@/components/layouts/not-found';
import { Navbar } from '@/components/ui/navbar';
import Page from '@/platform/layouts/page';

const initialWidth = window.innerWidth;

const initialScroll = { left: window.scrollX, top: window.scrollY };

/** Exposes real history traversal without replacing router navigation. */
function Back() {
    const navigate = useNavigate();

    return (
        <button
            type="button"
            onClick={() => {
                void navigate(-1);
            }}
        >
            Back
        </button>
    );
}

beforeEach(() => {
    window.innerWidth = 390;
    window.scrollTo(0, 0);
});

afterEach(() => {
    vi.restoreAllMocks();
    window.innerWidth = initialWidth;
    window.scrollTo(initialScroll);
});

function expectMissingPage(output: HTMLElement) {
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    const externalLinks = output.querySelectorAll<HTMLAnchorElement>('footer a[target="_blank"]');
    expect(externalLinks.length).toBeGreaterThan(0);
    for (const link of externalLinks) {
        expect(link.rel.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    }
}

async function openDrawer(output: HTMLElement) {
    const open = output.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]');

    if (!open) throw new Error('Expected the navigation toggle');

    await act(async () => open.click());
    expect(open.getAttribute('aria-expanded')).toBe('true');
    return open;
}

async function visitDocs() {
    const link = document.querySelector<HTMLAnchorElement>('[role="dialog"] a[href="/docs/"]');

    if (!link) throw new Error('Expected the mobile documentation link');

    // Act
    await act(async () => link.click());
}

async function goBack(output: HTMLElement, open: HTMLButtonElement) {
    // Assert history was pushed rather than replacing the page or entry.
    const back = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Back');

    if (!back) throw new Error('Expected history control');
    await act(async () => back.click());
    expect(output.querySelector('h1')?.textContent).toBe("We can't find that page");
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
    expect(open.getAttribute('aria-expanded')).toBe('false');
}

async function openWithPointer(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const open = output.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]');

    if (!open) throw new Error('Expected navigation toggle');
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => user.click(open));
    expect(open.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[role="dialog"] nav[aria-label="Public pages"]')).not.toBeNull();
    return open;
}

async function modifiedDocsClick() {
    const link = document.querySelector<HTMLAnchorElement>('[role="dialog"] a[href="/docs/"]');

    if (!link) throw new Error('Expected documentation link');
    expect(link.getAttribute('role')).toBeNull();
    const gesture = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });

    await act(async () => {
        link.dispatchEvent(gesture);
    });
    expect(gesture.defaultPrevented).toBe(false);
}

it('navigates away from a missing page and keeps the drawer closed on router back', async () => {
    // Arrange
    await withMounted(
        <>
            <Back />
            <Routes>
                <Route element={<Page />}>
                    <Route path="/docs/" element={<h1>Documentation</h1>} />
                    <Route path="/docs/*" element={<NotFound />} />
                </Route>
            </Routes>
        </>,
        async (output) => {
            expectMissingPage(output);

            const open = await openDrawer(output);

            await visitDocs();

            // Assert
            expect(output.querySelector('h1')?.textContent).toBe('Documentation');
            expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
            expect(open.getAttribute('aria-expanded')).toBe('false');
            await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

            await goBack(output, open);
        },
        { path: '/docs/missing/' }
    );
});

it('dismisses with Escape and restores focus so keyboard users can reopen navigation', async () => {
    const user = userEvent.setup();
    await withMounted(<Navbar />, async (output) => {
        const open = await openWithPointer(output, user);

        await act(async () => user.keyboard('{Escape}'));
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        await vi.waitFor(() => expect(document.activeElement).toBe(open));
        await act(async () => user.keyboard('{Enter}'));
        expect(open.getAttribute('aria-expanded')).toBe('true');
    });
});

it('leaves modified link gestures to the browser while closing the drawer', async () => {
    await withMounted(
        <>
            <Navbar />
            <Routes>
                <Route path="/" element={<h1>Home</h1>} />
                <Route path="/docs/" element={<h1>Docs</h1>} />
            </Routes>
        </>,
        async (output) => {
            const open = output.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]');

            if (!open) throw new Error('Expected navigation toggle');
            await act(async () => open.click());
            await modifiedDocsClick();

            expect(output.querySelector('h1')?.textContent).toBe('Home');
            expect(open.getAttribute('aria-expanded')).toBe('false');
            await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        }
    );
});

it('closes the mobile drawer at the desktop breakpoint and keeps it closed on return', async () => {
    // Arrange
    await withMounted(<Navbar />, async (output) => {
        const open = await openDrawer(output);

        // Act
        await act(async () => {
            window.innerWidth = 1023;
            window.dispatchEvent(new Event('resize'));
        });
        expect(open.getAttribute('aria-expanded')).toBe('true');
        const restoreFocus = vi.spyOn(open, 'focus');

        await act(async () => {
            window.innerWidth = 1024;
            window.dispatchEvent(new Event('resize'));
        });

        // Assert
        expect(output.contains(open)).toBe(false);
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        expect(restoreFocus).not.toHaveBeenCalled();

        await act(async () => {
            window.innerWidth = 390;
            window.dispatchEvent(new Event('resize'));
        });
        expect(output.querySelector('[aria-label="Open navigation"]')?.getAttribute('aria-expanded')).toBe('false');
    });
});
