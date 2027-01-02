/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as externalDiff from '@vscode/diff';
import { afterAll, beforeAll, describe, test } from 'bun:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { errorHandler, setUnexpectedErrorHandler } from '@/base/common/errors.js';
import { TextEdit, TextReplacement } from '@/editor/common/core/edits/textEdit.js';
import { Range } from '@/editor/common/core/range.js';
import { AbstractText, ArrayText } from '@/editor/common/core/text/abstractText.js';
import { DefaultLinesDiffComputer } from '@/editor/common/diff/defaultLinesDiffComputer/defaultLinesDiffComputer.js';
import { createExternalLinesDiffComputer } from '@/editor/common/diff/externalLinesDiffComputer.js';
import { LegacyLinesDiffComputer } from '@/editor/common/diff/legacyLinesDiffComputer.js';
import { ILinesDiffComputer, LinesDiff } from '@/editor/common/diff/linesDiffComputer.js';
import { DetailedLineRangeMapping, RangeMapping } from '@/editor/common/diff/rangeMapping.js';
import { verifyLinesDiff } from '@/editor/common/diff/verifyLinesDiff.js';

describe('diffing fixtures', () => {
    const previousHandler = errorHandler.getUnexpectedErrorHandler();
    beforeAll(() => {
        setUnexpectedErrorHandler((error) => {
            throw error;
        });
    });
    afterAll(() => setUnexpectedErrorHandler(previousHandler));

    const fixturesSrcDir = path.join(import.meta.dir, 'fixtures');
    const folders = fs.readdirSync(fixturesSrcDir).sort();

    function readFixture(folder: string) {
        const folderPath = path.join(fixturesSrcDir, folder);
        const files = fs.readdirSync(folderPath);

        const firstFileName = files.find((f) => f.startsWith('1.'))!;
        const secondFileName = files.find((f) => f.startsWith('2.'))!;

        const firstContent = fs.readFileSync(path.join(folderPath, firstFileName), 'utf8')
            .replaceAll('\r\n', '\n')
            .replaceAll('\r', '\n');
        const secondContent = fs.readFileSync(path.join(folderPath, secondFileName), 'utf8')
            .replaceAll('\r\n', '\n')
            .replaceAll('\r', '\n');
        return {
            folderPath,
            firstFileName,
            secondFileName,
            firstContent,
            secondContent,
            firstContentLines: firstContent.split(/\n/),
            secondContentLines: secondContent.split(/\n/),
            ignoreTrimWhitespace: folder.indexOf('trimws') >= 0
        };
    }

    function runTest(folder: string, diffingAlgoName: 'legacy' | 'advanced') {
        const {
            folderPath,
            firstFileName,
            secondFileName,
            firstContent,
            secondContent,
            firstContentLines,
            secondContentLines,
            ignoreTrimWhitespace
        } = readFixture(folder);

        const diffingAlgo =
            diffingAlgoName === 'legacy' ? new LegacyLinesDiffComputer() : new DefaultLinesDiffComputer();
        const diff = diffingAlgo.computeDiff(firstContentLines, secondContentLines, {
            ignoreTrimWhitespace,
            maxComputationTimeMs: Number.MAX_SAFE_INTEGER,
            computeMoves: true
        });

        if (diffingAlgoName === 'advanced' && !ignoreTrimWhitespace) {
            assertDiffCorrectness(diff, firstContentLines, secondContentLines);
        }

        function getDiffs(changes: readonly DetailedLineRangeMapping[]): IDetailedDiff[] {
            for (const c of changes) {
                RangeMapping.assertSorted(c.innerChanges ?? []);
            }

            return changes.map<IDetailedDiff>((c) => ({
                originalRange: c.original.toString(),
                modifiedRange: c.modified.toString(),
                innerChanges:
                    c.innerChanges?.map<IDiff>((c) => ({
                        originalRange: formatRange(c.originalRange, firstContentLines),
                        modifiedRange: formatRange(c.modifiedRange, secondContentLines)
                    })) || null
            }));
        }

        function formatRange(range: Range, lines: string[]): string {
            const toLastChar = range.endColumn === lines[range.endLineNumber - 1].length + 1;

            return (
                '[' +
                range.startLineNumber +
                ',' +
                range.startColumn +
                ' -> ' +
                range.endLineNumber +
                ',' +
                range.endColumn +
                (toLastChar ? ' EOL' : '') +
                ']'
            );
        }

        const actualDiffingResult: DiffingResult = {
            original: { content: firstContent, fileName: `./${firstFileName}` },
            modified: { content: secondContent, fileName: `./${secondFileName}` },
            diffs: getDiffs(diff.changes),
            moves: diff.moves.map((v) => ({
                originalRange: v.lineRangeMapping.original.toString(),
                modifiedRange: v.lineRangeMapping.modified.toString(),
                changes: getDiffs(v.changes)
            }))
        };
        if (actualDiffingResult.moves?.length === 0) {
            delete actualDiffingResult.moves;
        }

        const expectedFilePath = path.join(folderPath, `${diffingAlgoName}.expected.diff.json`);
        const expected: unknown = JSON.parse(fs.readFileSync(expectedFilePath, 'utf8'));
        assert.deepStrictEqual(actualDiffingResult, expected);
    }

    for (const folder of folders) {
        for (const diffingAlgoName of ['legacy', 'advanced'] as const) {
            test(`${folder}-${diffingAlgoName}`, () => {
                runTest(folder, diffingAlgoName);
            });
        }
    }

    test('all diff algorithms produce valid diffs on all fixtures', async () => {
        const algorithms: [string, ILinesDiffComputer][] = [
            ['advanced', new DefaultLinesDiffComputer()],
            ['advanced-external', await createExternalLinesDiffComputer(externalDiff, false)],
            ['advanced-wasm', await createExternalLinesDiffComputer(externalDiff, true)]
        ];
        const invalid: string[] = [];
        for (const folder of folders) {
            const { firstContentLines, secondContentLines } = readFixture(folder);
            for (const [name, algorithm] of algorithms) {
                for (const ignoreTrimWhitespace of [false, true]) {
                    const diff = algorithm.computeDiff(firstContentLines, secondContentLines, {
                        ignoreTrimWhitespace,
                        maxComputationTimeMs: 0,
                        computeMoves: false
                    });
                    const validity = verifyLinesDiff(diff, firstContentLines, secondContentLines, ignoreTrimWhitespace);
                    if (validity !== 'valid') {
                        invalid.push(`${folder} ${name} ignoreTrimWhitespace=${ignoreTrimWhitespace}: ${validity}`);
                    }
                }
            }
        }
        // Known bug of the built-in algorithm: when ignoring trim whitespace, it also hides whitespace changes inside lines that were joined.
        assert.deepStrictEqual(invalid, [
            'invalid-diff-bug advanced ignoreTrimWhitespace=true: invalid',
            'invalid-diff-trimws advanced ignoreTrimWhitespace=true: invalid'
        ]);
    });

    // The TypeScript backend of @vscode/diff is a port of the built-in algorithm. Both must agree, so `advanced` can switch to it.
    test('@vscode/diff (TS) agrees with the built-in algorithm on all fixtures', async () => {
        const builtin = new DefaultLinesDiffComputer();
        const external = await createExternalLinesDiffComputer(externalDiff, false);
        const format = (diff: LinesDiff) => [
            ...formatChanges(diff),
            ...diff.moves.map(
                (m) =>
                    `move ${m.lineRangeMapping.original.toString()}->${m.lineRangeMapping.modified.toString()} ${formatChanges({ changes: m.changes }).join(',')}`
            )
        ];
        const differences: string[] = [];
        for (const folder of folders) {
            const { firstContentLines, secondContentLines } = readFixture(folder);
            for (const ignoreTrimWhitespace of [false, true]) {
                const options = { ignoreTrimWhitespace, maxComputationTimeMs: 0, computeMoves: true };
                const expected = builtin.computeDiff(firstContentLines, secondContentLines, options);
                const actual = external.computeDiff(firstContentLines, secondContentLines, options);
                if (!ignoreTrimWhitespace) {
                    if (JSON.stringify(format(actual)) !== JSON.stringify(format(expected))) {
                        differences.push(`${folder}: differs`);
                    }
                } else if (
                    JSON.stringify(expected.changes.map((c) => c.toString())) !==
                    JSON.stringify(actual.changes.map((c) => c.toString()))
                ) {
                    // With trim whitespace ignored, the built-in algorithm ignores it while aligning lines; the package hides it afterwards.
                    differences.push(`${folder} ignoreTrimWhitespace: changed lines differ`);
                }
            }
        }
        assert.deepStrictEqual(differences, [
            // The original is empty. The built-in algorithm replaces the empty line, the package reports a pure insertion.
            'invalid-ranges: differs',
            'invalid-ranges ignoreTrimWhitespace: changed lines differ',
            'noisy-move1 ignoreTrimWhitespace: changed lines differ'
        ]);
    });

    test('@vscode/diff: ignoreTrimWhitespace hides only leading/trailing whitespace changes', async () => {
        const external = await createExternalLinesDiffComputer(externalDiff, false);
        const original = ['if (a) {', '\tfoo();  ', '}', 'bar(x, y);', '  ', 'let a = 1;'];
        const modified = ['if (a) {', '    foo();', '}', 'bar(x,  y);', '\t', 'let  a = 2;'];
        const diff = external.computeDiff(original, modified, {
            ignoreTrimWhitespace: true,
            maxComputationTimeMs: 0,
            computeMoves: false
        });
        assert.deepStrictEqual(formatChanges(diff), [
            '[4,5)->[4,5) {[4,7 -> 4,7]->[4,7 -> 4,8]}',
            '[6,7)->[6,7) {[6,4 -> 6,4]->[6,4 -> 6,5]} {[6,9 -> 6,10]->[6,10 -> 6,11]}'
        ]);
    });
});

function formatChanges(diff: Pick<LinesDiff, 'changes'>): string[] {
    return diff.changes.map(
        (c) =>
            `${c.original.toString()}->${c.modified.toString()} ${c.innerChanges?.map((i) => i.toString()).join(' ')}`
    );
}

interface DiffingResult {
    original: { content: string; fileName: string };
    modified: { content: string; fileName: string };

    diffs: IDetailedDiff[];
    moves?: IMoveInfo[];
}

interface IDetailedDiff {
    originalRange: string; // [startLineNumber, endLineNumberExclusive)
    modifiedRange: string; // [startLineNumber, endLineNumberExclusive)
    innerChanges: IDiff[] | null;
}

interface IDiff {
    originalRange: string; // [1,18 -> 1,19]
    modifiedRange: string; // [1,18 -> 1,19]
}

interface IMoveInfo {
    originalRange: string; // [startLineNumber, endLineNumberExclusive)
    modifiedRange: string; // [startLineNumber, endLineNumberExclusive)

    changes: IDetailedDiff[];
}

function assertDiffCorrectness(diff: LinesDiff, original: string[], modified: string[]) {
    const allInnerChanges = diff.changes.flatMap((c) => c.innerChanges!);
    const edit = rangeMappingsToTextEdit(allInnerChanges, new ArrayText(modified));
    const result = edit.normalize().apply(new ArrayText(original));

    assert.deepStrictEqual(result, modified.join('\n'));
}

function rangeMappingsToTextEdit(rangeMappings: readonly RangeMapping[], modified: AbstractText): TextEdit {
    return new TextEdit(
        rangeMappings.map((m) => {
            return new TextReplacement(m.originalRange, modified.getValueOfRange(m.modifiedRange));
        })
    );
}
