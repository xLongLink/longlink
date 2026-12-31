/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import { Extensions, IJSONContributionRegistry } from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { abbreviation, completion, document } from '@vswork/workbench/contrib/webLanguages/browser/documents.js';
import { documents } from '@vswork/workbench/contrib/webLanguages/browser/sync.js';

test('initial sync, incremental edits, reconnect and disposal follow the live model', async () => {
    const store = new DisposableStore();
    const model = store.add(createTextModel('a😀b', 'css'));
    const messages: object[] = [];
    let socket = { async send(message: object) { messages.push(message); return { result: [] }; } };
    const remote = documents(() => socket, Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution));
    const query = () => remote.query(model, { action: 'validate' });
    remote.watch(model, store);
    try {
        await query();
        model.applyEdits([{ range: new Range(1, 4, 1, 5), text: 'c' }]);
        await query();
        socket = { ...socket };
        await query();
        expect(messages[0]).toMatchObject({ text: 'a😀b' });
        expect(messages[1]).not.toHaveProperty('text');
        expect(messages[1]).toMatchObject({ changes: [{ offset: 3, length: 1, text: 'c' }] });
        expect(messages[2]).toMatchObject({ text: 'a😀c' });
    } finally {
        store.dispose();
    }
    expect(messages.at(-1)).toMatchObject({ action: 'close' });
});

test('cache eviction retries only the current version and never replays a stale edit command', async () => {
    const store = new DisposableStore();
    const model = store.add(createTextModel('p {}', 'css'));
    const messages: object[] = [];
    const socket = {
        async send(message: object) {
            messages.push(message);
            if ('base' in message) throw Object.assign(new Error('Resend document.'), { code: 'ESYNC' });
            return { result: [] };
        }
    };
    const remote = documents(() => socket, Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution));
    remote.watch(model, store);
    try {
        await remote.query(model, { action: 'validate' });
        const edit = remote.query(model, { action: 'format' });
        model.applyEdits([{ range: new Range(1, 1, 1, 2), text: 'main' }]);
        await expect(edit).rejects.toMatchObject({ name: 'Canceled' });
        expect(messages).toHaveLength(2);
        await remote.query(model, { action: 'validate' });
        await remote.query(model, { action: 'symbols' });
        expect(messages.at(-1)).toMatchObject({ action: 'symbols', text: 'main {}' });
    } finally {
        store.dispose();
    }
});

test('schema refresh sends only changed content and keeps the document synchronized', async () => {
    const store = new DisposableStore();
    const model = store.add(createTextModel('{}', 'json'));
    const schemas = Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution);
    const messages: string[] = [];
    const socket = { async send(message: object) { messages.push(JSON.stringify(message)); return { result: [] }; } };
    const remote = documents(() => socket, schemas);
    remote.watch(model, store);
    try {
        schemas.registerSchema('test://first#', { title: 'First schema' }, store);
        schemas.registerSchema('test://second', { title: 'Second schema' }, store);
        await remote.query(model, { action: 'validate' });
        schemas.registerSchema('test://first#', { title: 'Replacement' }, store);
        remote.resetSchemas('test://first#');
        await remote.query(model, { action: 'validate' });
        expect(messages[0]).toContain('Second schema');
        expect(messages[1]).toContain('Replacement');
        expect(messages[1]).not.toContain('Second schema');
        expect(messages[1]).not.toContain('"text":"{}"');
    } finally {
        store.dispose();
    }
});

test('completion edits convert UTF-16 ranges and strip snippet placeholders', () => {
    const edit = completion({
        label: 'color', insertTextFormat: 2,
        textEdit: { range: { start: { line: 1, character: 4 }, end: { line: 1, character: 7 } }, newText: 'color: $1;' }
    }, new Range(1, 1, 1, 1));
    expect(edit.range).toEqual(new Range(2, 5, 2, 8));
    expect(edit.insertText).toBe('color: ;');
});

test('Emmet preserves the surrounding markup and removes tab stops from repeated elements', () => {
    const model = createTextModel('<main>ul>li*2</main>', 'html');
    try {
        const edit = abbreviation(document(model), { line: 0, character: 13 }, 'html', {});
        expect(edit?.range).toEqual(new Range(1, 7, 1, 14));
        expect(edit?.text).toBe('<ul>\n\t<li></li>\n\t<li></li>\n</ul>');
    } finally {
        model.dispose();
    }
});
