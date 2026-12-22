// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { Card } from '@/views';
import { LinkNavigationContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { scriptUrl } from '../urls';

async function activateControls(controls: NodeListOf<HTMLElement>) {
    const user = userEvent.setup();
    for (const control of controls) {
        control.focus();
        expect(document.activeElement).toBe(control);
        await act(async () => {
            await user.keyboard('{Enter} ');
            control.click();
        });
    }
}

async function activateCard(output: HTMLElement) {
    const controls = output.querySelectorAll<HTMLElement>('[data-slot="card-control"]');
    expect(controls).toHaveLength(3);
    const texts = output.querySelectorAll('p');
    expect(texts).toHaveLength(3);
    const nestedButton = output.querySelector<HTMLButtonElement>('button:not([data-slot="card-control"])');
    const link = output.querySelector('a');

    if (!nestedButton || !link) throw new Error('Expected nested button and disabled link');

    await activateControls(controls);

    await act(async () => {
        for (const text of texts) text.click();
        nestedButton.click();
    });
    return link;
}

it('keeps disabled primary controls focusable without live destinations or activation', async () => {
    const action = vi.fn<() => void>();
    const changed = vi.fn<(selected: boolean) => void>();
    const nested = vi.fn<() => void>();
    const navigate = vi.fn<(path: string) => void>();
    await withMounted(
        <LinkNavigationContext value={{ baseUrl: 'https://example.com/app/', navigate, download: vi.fn() }}>
            <Card label="Action" disabled onClick={action}>
                <p>Action</p>
                <button type="button" onClick={nested}>
                    Nested
                </button>
            </Card>
            <Card label="Selection" disabled selected={false} onSelectedChange={changed}>
                <p>Selection</p>
            </Card>
            <Card label="Link" disabled href="/orders">
                <p>Link</p>
            </Card>
        </LinkNavigationContext>,
        async (output) => {
            const link = await activateCard(output);
            expect(link.hasAttribute('href')).toBe(false);
            expect(action).not.toHaveBeenCalled();
            expect(changed).not.toHaveBeenCalled();
            expect(navigate).not.toHaveBeenCalled();
            expect(nested).toHaveBeenCalledOnce();
        }
    );
});

it('routes plain surface clicks through the validated primary link without stealing nested links', async () => {
    const navigate = vi.fn<(path: string) => void>();
    const nested = vi.fn((event: React.MouseEvent) => event.preventDefault());
    await withMounted(
        <LinkNavigationContext value={{ baseUrl: 'https://example.com/app/', navigate, download: vi.fn() }}>
            <Card href="/orders">
                <p>Order</p>
                <a href="/other" onClick={nested}>
                    Other
                </a>
            </Card>
        </LinkNavigationContext>,
        async (output) => {
            await act(async () => {
                output.querySelector<HTMLAnchorElement>('a:not([data-slot="card-control"])')?.click();
            });
            expect(nested).toHaveBeenCalledOnce();
            expect(navigate).not.toHaveBeenCalled();
            await act(async () => {
                output.querySelector('p')?.click();
            });
            expect(navigate).toHaveBeenCalledExactlyOnceWith('/orders');
            expect(output.querySelector('a')?.href).toBe('https://example.com/app/orders');
        }
    );
});

function linkCards(output: HTMLElement) {
    const elements = output.querySelectorAll<HTMLElement>('[data-slot="card"]');
    if (elements.length < 2) throw new Error('Expected safe and unsafe link cards');
    const [card, unsafeCard] = elements;
    const anchor = card.querySelector('a');
    const unsafeAnchor = unsafeCard.querySelector('a');

    if (!anchor || !unsafeAnchor) throw new Error('Expected primary links');
    return { card, unsafeCard, anchor, unsafeAnchor };
}

it('forwards modifier and middle gestures using the resolved destination and rejects unsafe URLs', async () => {
    const navigate = vi.fn<(path: string) => void>();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);

    try {
        await withMounted(
            <LinkNavigationContext value={{ baseUrl: 'https://example.com/app/', navigate, download: vi.fn() }}>
                <Card href="/orders">
                    <p>Order</p>
                </Card>
                <Card href={scriptUrl}>
                    <p>Unsafe</p>
                </Card>
            </LinkNavigationContext>,
            async (output) => {
                const { card, unsafeCard, anchor, unsafeAnchor } = linkCards(output);
                const gestures: boolean[] = [];
                anchor.addEventListener('click', (event) => {
                    gestures.push(event.ctrlKey);
                    event.preventDefault();
                });
                await act(async () => {
                    card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
                    card.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 1 }));
                    unsafeCard.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                    unsafeCard.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 1 }));
                });
                expect(gestures).toEqual([true]);
                expect(open).toHaveBeenCalledExactlyOnceWith(
                    'https://example.com/app/orders',
                    '_blank',
                    'noopener,noreferrer'
                );
                expect(navigate).not.toHaveBeenCalled();
                expect(unsafeAnchor.hasAttribute('href')).toBe(false);
            }
        );
    } finally {
        open.mockRestore();
    }
});
