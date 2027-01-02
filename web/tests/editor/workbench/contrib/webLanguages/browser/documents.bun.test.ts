/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';
import { CancellationToken, CancellationTokenSource } from '@/base/common/cancellation.js';
import { DisposableStore } from '@/base/common/lifecycle.js';
import { URI } from '@/base/common/uri.js';
import { Range } from '@/editor/common/core/range.js';
import { createTextModel } from '@web/tests/editor/editor/common/testTextModel.js';
import { Extensions, IJSONContributionRegistry } from '@/platform/jsonschemas/common/jsonContributionRegistry.js';
import { Registry } from '@/platform/registry/common/platform.js';
import { abbreviation, completion, document } from '@/workbench/contrib/webLanguages/browser/documents.js';
import { documents } from '@/workbench/contrib/webLanguages/browser/sync.js';

test('workspace words honor scope, prefer the current model and reuse unchanged IDE results', async () => {
    const store = new DisposableStore();
    const messages: object[] = [];
    let socket = {
        async send(message: object) {
            messages.push(message);
            return { result: ['shared', 'prefix', 'text' in message ? String(message.text) : 'updated'] };
        }
    };
    const remote = documents(() => socket, Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution));
    for (const [scheme, language] of [['vswork-git', 'python'], ['vswork', 'css'], ['file', 'python']]) {
        remote.watch(store.add(createTextModel(scheme, language, {}, URI.parse(`${scheme}:/other`))), store);
    }
    const model = store.add(createTextModel('active', 'python', {}, URI.parse('vswork:/active')));
    remote.watch(model, store);
    const words = (mode: string) => remote.words(model, mode, 'prefix', CancellationToken.None);
    try {
        expect(await words('off')).toBeUndefined();
        expect(messages).toHaveLength(0);
        expect(await words('currentDocument')).toEqual(new Set(['shared', 'active']));
        expect(await words('matchingDocuments')).toEqual(new Set(['shared', 'active', 'vswork-git']));
        expect(await words('allDocuments')).toEqual(new Set(['shared', 'active', 'vswork-git', 'vswork']));
        expect(messages).toHaveLength(3);
        expect(messages[0]).toMatchObject({ action: 'words', language: 'plaintext', text: 'active' });
        expect(messages[2]).toMatchObject({ language: 'css' });

        model.applyEdits([{ range: new Range(1, 1, 1, 7), text: 'updated' }]);
        expect(await words('currentDocument')).toEqual(new Set(['shared', 'updated']));
        expect(messages[3]).toMatchObject({ base: 1, changes: [{ offset: 0, length: 6, text: 'updated' }] });
        socket = { ...socket };
        await words('currentDocument');
        expect(messages[4]).toMatchObject({ text: 'updated' });
    } finally {
        store.dispose();
    }
    expect(messages.at(-1)).toMatchObject({ action: 'close', language: 'plaintext', uri: 'vswork:/active' });
});

test('the word limit stops requests before other documents are synchronized', async () => {
    const store = new DisposableStore();
    const messages: object[] = [];
    const socket = { async send(message: object) {
        messages.push(message);
        return { result: Array.from({ length: 10002 }, (_, i) => `word${i}`) };
    } };
    const remote = documents(() => socket, Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution));
    const model = store.add(createTextModel('word0', 'css', {}, URI.parse('vswork:/active')));
    remote.watch(store.add(createTextModel('other', 'css', {}, URI.parse('vswork:/other'))), store);
    remote.watch(model, store);
    try {
        const words = await remote.words(model, 'allDocuments', 'word0', CancellationToken.None);
        expect(words?.size).toBe(10000);
        expect(words?.has('word0')).toBeFalse();
        expect(messages).toHaveLength(1);
        expect(messages[0]).toMatchObject({ text: 'word0' });
    } finally {
        store.dispose();
    }
});

test('cancelled and superseded word requests cannot publish mixed versions', async () => {
    const store = new DisposableStore();
    const model = store.add(createTextModel('active', 'python', {}, URI.parse('vswork:/active')));
    const source = new CancellationTokenSource();
    const socket = { async send(message: object) {
        if ('text' in message && message.text === 'other') model.setValue('changed');
        return { result: ['old'] };
    } };
    const remote = documents(() => socket, Registry.as<IJSONContributionRegistry>(Extensions.JSONContribution));
    remote.watch(model, store);
    remote.watch(store.add(createTextModel('other', 'python', {}, URI.parse('vswork:/other'))), store);
    try {
        const pending = remote.words(model, 'matchingDocuments', undefined, source.token);
        source.cancel();
        await expect(pending).rejects.toMatchObject({ name: 'Canceled' });
        expect(await remote.words(model, 'matchingDocuments', undefined, CancellationToken.None)).toBeUndefined();
    } finally {
        source.dispose();
        store.dispose();
    }
});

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
