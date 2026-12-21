// Allow the Platform's 120-second Solution proxy timeout to finish, including cold starts.
export const REQUEST_TIMEOUT = 130_000;

type PendingRequest<T> = {
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
};

/** Owns request identifiers and deadlines without interpreting channel messages. */
export class PendingRequests<T> {
    private sequence = 0;
    private closed: Error | undefined;
    private readonly pending = new Map<number, PendingRequest<T>>();
    private readonly timeoutMessage: string;

    constructor(timeoutMessage: string) {
        this.timeoutMessage = timeoutMessage;
    }

    async request(send: (id: number) => void): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            if (this.closed) {
                reject(this.closed);
                return;
            }

            const id = this.sequence++;
            const timer = setTimeout(() => {
                this.take(id)?.reject(new Error(this.timeoutMessage));
            }, REQUEST_TIMEOUT);
            this.pending.set(id, { resolve, reject, timer });

            try {
                send(id);
            } catch (error) {
                this.take(id)?.reject(error);
            }
        });
    }

    take(id: number): PendingRequest<T> | undefined {
        const request = this.pending.get(id);
        if (!request) return;
        this.pending.delete(id);
        clearTimeout(request.timer);
        return request;
    }

    dispose(error: Error): void {
        this.closed = error;
        for (const request of this.pending.values()) {
            clearTimeout(request.timer);
            request.reject(error);
        }
        this.pending.clear();
    }
}
