import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = path.resolve(import.meta.dirname, '../../../src');

test('editor styles live outside vs', () => {
    const misplaced = fs.globSync('vs/**/*.css', { cwd: src });
    assert.deepEqual(misplaced, []);
});

test('UI components leave command registration to the application and base widgets stay independent of the workbench', () => {
    const violations: string[] = [];
    const registration = /\b(?:registerAction2|registerEditorAction|registerEditorCommand|registerCommand|registerCommandAndKeybindingRule|registerKeybindingRule|registerWorkbenchContribution2?|registerEditorContribution|registerSingleton|registerViewContainer|MenuRegistry\.appendMenuItems?|Registry\.add|createDecorator)\s*[(<]/;
    const workbench = /['"]@\/(?:vs\/workbench|ui\/(?:workbench|features))\//;

    for (const file of fs.globSync('ui/**/*.{ts,tsx}', { cwd: src })) {
        const source = fs.readFileSync(path.join(src, file), 'utf8');
        if (registration.test(source)) violations.push(`${file}: application registration`);
        if (file.startsWith(`ui${path.sep}base${path.sep}`) && workbench.test(source)) {
            violations.push(`${file}: workbench dependency`);
        }
    }

    assert.deepEqual(violations, []);
});
