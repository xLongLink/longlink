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
