import { useApiError } from '@/lib/errors';
import { useConfirmAction } from '@xlonglink/core/views/lib/hooks/use-confirm-action';

export function useAction() {
    const reportError = useApiError();
    const { isPending, inFlight, run } = useConfirmAction();

    function runAction(action: () => void | Promise<void>) {
        run(async () => {
            try {
                await action();
            } catch (cause) {
                reportError(cause);
            }
        });
    }

    return { isPending, inFlight, run: runAction };
}
