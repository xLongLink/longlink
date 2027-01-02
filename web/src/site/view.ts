import { type Component, mount, unmount } from 'svelte';

export type View = (target: HTMLElement) => () => void;

export function view<Props extends Record<string, unknown>>(component: Component<Props>, props: Props): View {
    return (target) => {
        const instance = mount(component, { target, props });
        return () => {
            void unmount(instance);
        };
    };
}

const mounted = new WeakMap<HTMLElement, () => void>();

export function render(page: View | undefined, target: HTMLElement) {
    mounted.get(target)?.();
    mounted.delete(target);
    if (page) mounted.set(target, page(target));
}
