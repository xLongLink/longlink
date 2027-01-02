import { expect, test } from 'bun:test';
import { Admission } from '../src/admission';

test('a tunnel ticket only opens its own project and cannot authenticate editor traffic directly', () => {
    const notes = new Admission();
    const repo = new Admission();
    const ticket = notes.issue();

    const session = notes.exchange(ticket);

    expect(session).toBeDefined();
    expect(notes.remaining(session!)).toBeGreaterThan(0);
    expect(notes.remaining(ticket)).toBe(0);
    expect(repo.exchange(ticket)).toBeUndefined();
    expect(repo.remaining(session!)).toBe(0);
});
