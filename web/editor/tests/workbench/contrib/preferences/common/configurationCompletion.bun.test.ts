/* SPDX-License-Identifier: MIT */

import { expect, test } from 'bun:test';

import { completionSpan } from '../../../../../../src/vs/workbench/contrib/preferences/common/configurationCompletion.js';

test('replacing part of a configuration expression preserves adjacent expressions', () => {
    function replace(input: string, kind: Parameters<typeof completionSpan>[2], value: string) {
        const line = input.replace('|', '');
        const { start, end } = completionSpan(line, input.indexOf('|'), kind);
        return line.slice(0, start) + value + line.slice(end);
    }
    expect(replace('"${fi|le}${cwd}"', 'variable', '${relativeFile}')).toBe('"${relativeFile}${cwd}"');
    expect(replace('"${file}|"', 'variable', '${cwd}')).toBe('"${file}${cwd}"');
    expect(replace('"${a|"', 'variable', '${dirty}')).toBe('"${dirty}"');
    expect(replace('"a && ed|itorFocus"', 'context', 'editorTextFocus')).toBe('"a && editorTextFocus"');
    expect(replace('"[css][ht|ml]"', 'override', '[json]')).toBe('"[css][json]"');
    expect(replace('"*.txt": "|bat"', 'language', 'json')).toBe('"*.txt": "json"');
});
