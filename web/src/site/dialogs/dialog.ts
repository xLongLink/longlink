export const dialogClass =
    'm-auto h-[min(900px,80dvh)] w-[min(1400px,80vw)] max-h-full max-w-full overflow-hidden rounded-lg border bg-background text-inherit shadow-xl open:flex open:flex-col';

export function showDialog(label: string, render: (dialog: HTMLDialogElement) => () => void) {
    const dialog = document.createElement('dialog');
    dialog.className = dialogClass;
    dialog.setAttribute('aria-label', label);
    const dispose = render(dialog);
    dialog.onclose = () => {
        dispose();
        dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
}
