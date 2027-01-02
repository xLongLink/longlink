export function content(value: Node | string) {
    return (container: HTMLElement) => {
        container.replaceChildren(value);
    };
}
