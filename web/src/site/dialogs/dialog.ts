export const dialogClass =
    'm-auto w-[min(390px,94vw)] overflow-auto rounded-lg border bg-background text-inherit shadow-xl';

export function showDialog(label: string, render: (dialog: HTMLDialogElement) => () => void) {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', label);
    const dispose = render(dialog);
    dialog.onclose = () => {
        dispose();
        dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
}
