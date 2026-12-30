/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

import { getNpmAuditCommands } from '../features/npmAuditQuickFix';
import { isRecord } from '../features/npmViewParser';

function getAuditQuickFix() {
    const manifest: unknown = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
    assert.ok(isRecord(manifest) && isRecord(manifest.contributes));
    const fixes: unknown = manifest.contributes.terminalQuickFixes;
    assert.ok(Array.isArray(fixes));
    const fix: unknown = fixes.find((entry: unknown) => isRecord(entry) && entry.id === 'ms-vscode.npm-audit');
    assert.ok(isRecord(fix) && isRecord(fix.outputMatcher), 'Missing npm audit quick fix');
    const { length, lineMatcher } = fix.outputMatcher;
    assert.ok(typeof length === 'number' && typeof lineMatcher === 'string');
    return { commandExitResult: fix.commandExitResult, outputMatcher: { length, lineMatcher } };
}
const quickFix = getAuditQuickFix();

/**
 * Matches the output the way the workbench does: the last `length` lines,
 * joined, against the contributed `lineMatcher`, and returns the commands
 * the provider suggests.
 */
function getQuickFixes(output: string): string[] {
    const lines = output.split('\n').slice(-quickFix.outputMatcher.length);
    const match = lines.join('\n').match(quickFix.outputMatcher.lineMatcher);
    return match ? getNpmAuditCommands(match[1]) : [];
}

suite('npm audit terminal quick fix', () => {
    test('suggests audit commands when several vulnerabilities are reported', () => {
        assert.deepStrictEqual(
            getQuickFixes(
                [
                    'added 120 packages, and audited 121 packages in 3s',
                    '',
                    '3 vulnerabilities (1 moderate, 2 high)',
                    '',
                    'To address all issues, run:',
                    '  npm audit fix',
                    '',
                    'Run `npm audit` for details.'
                ].join('\n')
            ),
            ['npm audit fix', 'npm audit']
        );
    });

    test('suggests audit commands when a single vulnerability is reported', () => {
        assert.deepStrictEqual(
            getQuickFixes(
                [
                    'added 1 package, and audited 2 packages in 1s',
                    '',
                    '1 high severity vulnerability',
                    '',
                    'To address all issues (including breaking changes), run:',
                    '  npm audit fix --force',
                    '',
                    'Run `npm audit` for details.'
                ].join('\n')
            ),
            ['npm audit fix --force', 'npm audit']
        );
    });

    test('suggests nothing when no vulnerabilities are reported', () => {
        assert.deepStrictEqual(
            getQuickFixes(['added 1 package, and audited 2 packages in 1s', '', 'found 0 vulnerabilities'].join('\n')),
            []
        );
    });

    test('declares the exit result it applies to', () => {
        assert.strictEqual(quickFix.commandExitResult, 'success');
    });
});
