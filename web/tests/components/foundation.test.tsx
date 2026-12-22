// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import Home from '@/platform/routes/index';

import { withMounted } from '../render';

const intersections: VisibilityObserver[] = [];

/** Supplies viewport visibility at the DOM observer boundary. */
class VisibilityObserver extends IntersectionObserver {
    public readonly onIntersection: IntersectionObserverCallback;
    public target: Element | undefined;
    public disconnected = false;

    public constructor(onIntersection: IntersectionObserverCallback) {
        super(onIntersection);
        this.onIntersection = onIntersection;
        intersections.push(this);
    }

    public override observe(target: Element) {
        this.target = target;
    }

    public override disconnect() {
        this.disconnected = true;
    }

    public emit(visible: boolean) {
        const { target } = this;

        if (!target || this.disconnected) return;
        const bounds = target.getBoundingClientRect();
        this.onIntersection(
            [
                {
                    target,
                    isIntersecting: visible,
                    intersectionRatio: visible ? 1 : 0,
                    boundingClientRect: bounds,
                    intersectionRect: bounds,
                    rootBounds: null,
                    time: performance.now()
                }
            ],
            this
        );
    }
}

/** Advances through the real animation-frame queue. */
async function nextFrame() {
    await act(async () => {
        const frame = Promise.withResolvers<number>();
        window.requestAnimationFrame(frame.resolve);
        await frame.promise;
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    intersections.length = 0;
});

function expectAccessibleRows(output: HTMLElement) {
    for (const label of ['Industries', 'Use cases']) {
        const namedLists = output.querySelectorAll(`ul[aria-label="${label}"]`);
        expect(namedLists).toHaveLength(1);
        const [list] = namedLists;

        if (!list?.parentElement) throw new Error(`Expected ${label} row`);
        const rowLists = [...list.parentElement.querySelectorAll('ul')];
        expect(rowLists.filter((rowList) => rowList.getAttribute('aria-hidden') !== 'true')).toEqual([list]);

        for (const duplicate of rowLists.filter((rowList) => rowList !== list)) {
            expect(duplicate.hasAttribute('aria-label')).toBe(false);
            expect(duplicate.hasAttribute('aria-labelledby')).toBe(false);
        }
    }
}

it('exposes each row once and lets keyboard users focus the pause region', async () => {
    const user = userEvent.setup();

    await withMounted(<Home />, async (output) => {
        const section = output.querySelector('section.foundation');

        if (!section) throw new Error('Expected Foundation section');
        await act(async () => {
            await user.tab();
            await user.tab();
        });
        expect(document.activeElement).toBe(section);
        expect(output.querySelector(`#${section.getAttribute('aria-labelledby')}`)?.tagName).toBe('H2');

        expectAccessibleRows(output);
    });
});

function viewport() {
    vi.stubGlobal('IntersectionObserver', VisibilityObserver);
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = false;
    vi.spyOn(preference, 'matches', 'get').mockImplementation(() => reduced);
    vi.spyOn(window, 'matchMedia').mockReturnValue(preference);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1200);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    const measure = vi.fn(() => new DOMRect(0, 800, 1200, 400));
    return {
        measure,
        preference,
        async setReduced(value: boolean) {
            reduced = value;
            preference.dispatchEvent(new Event('change'));
            await nextFrame();
        }
    };
}

type Viewport = ReturnType<typeof viewport>;

async function observeMotion(output: HTMLElement, { measure }: Viewport) {
    const section = output.querySelector<HTMLElement>('section.foundation');

    if (!section) throw new Error('Expected Foundation section');
    vi.spyOn(section, 'getBoundingClientRect').mockImplementation(measure);
    const observer = intersections.find((entry) => entry.target === section);
    if (!observer) throw new Error('Expected Foundation observer');

    expect(observer.target).toBe(section);
    expect(section.dataset.paused).toBe('true');
    window.dispatchEvent(new Event('scroll'));
    await nextFrame();
    expect(section.style.getPropertyValue('--foundation-scroll')).toBe('');
    return { section, observer };
}

type Motion = Awaited<ReturnType<typeof observeMotion>>;

function pixels(offset: string) {
    expect(offset).toMatch(/px$/u);
    return Number(offset.slice(0, -2));
}

async function scrollThrough({ section, observer }: Motion, { measure }: Viewport) {
    // Entering at the bottom starts with a positive offset, then scrolling reverses it.
    observer.emit(true);
    await nextFrame();
    expect(section.dataset.paused).toBe('false');
    expect(pixels(section.style.getPropertyValue('--foundation-scroll'))).toBeGreaterThan(0);
    measure.mockReturnValue(new DOMRect(0, -400, 1200, 400));
    window.dispatchEvent(new Event('scroll'));
    await nextFrame();
    const offset = section.style.getPropertyValue('--foundation-scroll');
    expect(pixels(offset)).toBeLessThan(0);
    return offset;
}

async function pauseOffscreen({ section, observer }: Motion, { measure }: Viewport) {
    observer.emit(false);
    measure.mockClear();
    window.dispatchEvent(new Event('scroll'));
    await nextFrame();
    expect(section.dataset.paused).toBe('true');
    expect(measure).not.toHaveBeenCalled();

    // Leave one real frame pending so unmount must cancel it.
    observer.emit(true);
    measure.mockClear();
}

it('limits motion to visible content, follows reduced-motion changes, and cleans up', async () => {
    const screen = viewport();
    await withMounted(<Home />, async (output) => {
        const motion = await observeMotion(output, screen);
        const offset = await scrollThrough(motion, screen);

        // Preference changes affect an already-visible section without another scroll.
        await screen.setReduced(true);
        expect(motion.section.style.getPropertyValue('--foundation-scroll')).toBe('0px');
        await screen.setReduced(false);
        expect(motion.section.style.getPropertyValue('--foundation-scroll')).toBe(offset);
        await pauseOffscreen(motion, screen);
    });

    expect(intersections.find((entry) => entry.target?.matches('section.foundation'))?.disconnected).toBe(true);
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
    screen.preference.dispatchEvent(new Event('change'));
    await nextFrame();
    expect(screen.measure).not.toHaveBeenCalled();
});
