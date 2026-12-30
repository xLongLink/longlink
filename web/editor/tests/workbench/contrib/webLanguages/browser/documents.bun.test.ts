/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';
import { jsonService } from '@vswork/core/common/webLanguages.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import { abbreviation, completion, createDocuments, document, position, range, textEdit } from '@vswork/workbench/contrib/webLanguages/browser/documents.js';

test('Handlebars rename changes paired tags and preserves interpolation', () => {
    const model = createTextModel('<div>{{name}}</div>', 'handlebars');
    try {
        const parsed = createDocuments(jsonService({}))(model);
        const edits = parsed.rename?.({ line: 0, character: 2 }, 'article')?.changes?.[model.uri.toString()];
        model.applyEdits(edits!.map(textEdit));
        expect(model.getValue()).toBe('<article>{{name}}</article>');
    } finally {
        model.dispose();
    }
});

test('embedded color edits retain the HTML source offsets', async () => {
    const model = createTextModel('<style>\np { color: #f00 }\n</style>', 'html');
    try {
        const parsed = createDocuments(jsonService({}))(model);
        const [red] = await parsed.colors();
        expect(model.getValueInRange(range(red.range))).toBe('#f00');
        const choices = parsed.presentations({ red: 0, green: 0, blue: 1, alpha: 1 }, red.range);
        const blue = choices.find(item => item.label === '#0000ff');
        model.applyEdits([textEdit(blue!.textEdit!)]);
        expect(model.getValue()).toBe('<style>\np { color: #0000ff }\n</style>');
    } finally {
        model.dispose();
    }
});

test('CSS completions inside HTML replace only the property name', async () => {
    const model = createTextModel('<style>\np { col }\n</style>', 'html');
    try {
        const parsed = createDocuments(jsonService({}))(model);
        const list = await parsed.complete(position({ lineNumber: 2, column: 8 }));
        const color = list?.items.find(item => item.label === 'color');
        expect(color).toBeDefined();
        const edit = completion(color!, new Range(1, 1, 1, 1));
        expect(edit.range).toEqual(new Range(2, 5, 2, 8));
        expect(edit.insertText).toBe('color: ;');
    } finally {
        model.dispose();
    }
});

test('JSON diagnostics follow edits and the selected JSON dialect', async () => {
    const model = createTextModel('{"value":}', 'json');
    const get = createDocuments(jsonService({}));
    try {
        expect((await get(model).validate()).length).toBeGreaterThan(0);
        model.setValue('{"value":1}');
        expect(await get(model).validate()).toEqual([]);
        model.setValue('// comment\n{"value":1,}');
        expect((await get(model).validate()).length).toBeGreaterThan(0);
        model.setLanguage('jsonc');
        expect(await get(model).validate()).toEqual([]);
    } finally {
        model.dispose();
    }
});

test('SCSS navigation points to the variable declaration in editor coordinates', async () => {
    const model = createTextModel('$accent: red;\np { color: $accent }', 'scss');
    try {
        const parsed = createDocuments(jsonService({}))(model);
        const [target] = await parsed.definition(position({ lineNumber: 2, column: 14 }));
        expect(target.uri.toString()).toBe(model.uri.toString());
        expect(target.range.getStartPosition().toString()).toBe('(1,1)');
    } finally {
        model.dispose();
    }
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
