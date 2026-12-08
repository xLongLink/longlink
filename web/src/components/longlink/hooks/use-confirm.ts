import { useContext } from 'react';
import { ConfirmationContext } from '@/lib/confirmation';

export type { ConfirmationOptions } from '@/lib/confirmation';

/** Opens the current View or page's confirmation dialog. */
export function useConfirm() {
    const confirm = useContext(ConfirmationContext);
    if (!confirm) throw new Error('useConfirm requires the LongLink runtime');
    return confirm;
}
