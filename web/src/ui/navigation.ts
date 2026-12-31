/* SPDX-License-Identifier: MIT */

export function navigationIndex(event: KeyboardEvent, index: number, count: number, axis: 'horizontal' | 'vertical') {
    if (!count || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const horizontal = axis === 'horizontal';
    let next: number;
    switch (event.key) {
        case horizontal ? 'ArrowLeft' : 'ArrowUp':
            next = index <= 0 ? count - 1 : index - 1;
            break;
        case horizontal ? 'ArrowRight' : 'ArrowDown':
            next = (index + 1) % count;
            break;
        case 'Home':
            next = 0;
            break;
        case 'End':
            next = count - 1;
            break;
        default:
            return;
    }
    event.preventDefault();
    event.stopPropagation();
    return next;
}
