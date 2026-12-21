export function observeAnnouncements(output: HTMLElement) {
    const announcements: string[] = [];

    const observer = new MutationObserver(() => {
        const text = output.querySelector('.native-auth-banner [role="status"]')?.textContent;

        if (text !== undefined && text !== '' && announcements.at(-1) !== text) announcements.push(text);
    });

    observer.observe(output, { childList: true, subtree: true, characterData: true });
    return {
        announcements,
        [Symbol.dispose]() {
            observer.disconnect();
        }
    };
}
