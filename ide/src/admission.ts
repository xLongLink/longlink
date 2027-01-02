import { randomBytes } from 'node:crypto';

export class Admission {
    private tickets = new Map<string, number>();
    private sessions = new Map<string, number>();

    issue() {
        for (const entries of [this.tickets, this.sessions]) {
            for (const [key, expires] of entries) if (expires <= Date.now()) entries.delete(key);
        }
        const ticket = randomBytes(32).toString('hex');
        this.tickets.set(ticket, Date.now() + 60_000);
        return ticket;
    }

    exchange(ticket: string) {
        if ((this.tickets.get(ticket) ?? 0) <= Date.now()) return;
        const session = randomBytes(32).toString('hex');
        this.sessions.set(session, Date.now() + 8 * 3600_000);
        return session;
    }

    remaining(session: string) {
        return Math.max(0, (this.sessions.get(session) ?? 0) - Date.now());
    }
}
