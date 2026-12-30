/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { basename, join } from 'node:path';

import { update } from 'vscode-grammar-updater';

interface Pattern {
    name?: string;
    include?: string;
    begin?: string;
    match?: string;
    captures?: Record<string, Pattern>;
}

interface Grammar {
    name: string;
    scopeName: string;
    fileTypes: string[];
    repository: Record<string, { patterns: Pattern[] }>;
    patterns: Pattern[];
    injections: Record<string, unknown>;
}

function visit(value: unknown, fn: (rule: Record<string, unknown>, key: string) => void, key = ''): void {
    if (!value || typeof value !== 'object') {
        return;
    }
    fn(value as Record<string, unknown>, key);
    for (const [property, child] of Object.entries(value)) {
        visit(child, fn, property);
    }
}

function renameScope(grammar: Grammar, name: string, from: RegExp, to: string): void {
    grammar.name = name;
    grammar.scopeName = `source${to}`;
    visit(grammar.repository, (rule) => {
        for (const key of ['name', 'contentName']) {
            if (typeof rule[key] === 'string') {
                rule[key] = rule[key].replace(from, to);
            }
        }
    });
}

function patchTypeScript(grammar: Grammar): void {
    const { jsdoctype, 'support-objects': support } = grammar.repository;
    jsdoctype.patterns = jsdoctype.patterns.filter((pattern) => !pattern.name?.includes('illegal'));
    support.patterns = support.patterns.filter((pattern) => {
        if (
            pattern.match &&
            /\b(HTMLElement|ATTRIBUTE_NODE|stopImmediatePropagation|JSON|Math)\b/.test(pattern.match)
        ) {
            return false;
        }
        if (
            pattern.name &&
            /^support\.(class\.(error|builtin|node)\.|function\.|variable\.object\.node)/.test(pattern.name)
        ) {
            return false;
        }
        return !Object.values(pattern.captures ?? {}).some(
            (capture) =>
                capture.name?.startsWith('support.variable.object.process') ||
                capture.name?.startsWith('support.class.console')
        );
    });
}

function adaptInjectionScope(grammar: Grammar) {
    // we're using the HTML grammar from https://github.com/textmate/html.tmbundle which has moved away from source.js.embedded.html
    // also we need to add source.css scope for PHP code in <style> tags, which are handled differently in atom
    const oldInjectionKey =
        'text.html.php - (meta.embedded | meta.tag), L:((text.html.php meta.tag) - (meta.embedded.block.php | meta.embedded.line.php)), L:(source.js.embedded.html - (meta.embedded.block.php | meta.embedded.line.php))';
    const newInjectionKey =
        'text.html.php - (meta.embedded | meta.tag), L:((text.html.php meta.tag) - (meta.embedded.block.php | meta.embedded.line.php)), L:(source.js - (meta.embedded.block.php | meta.embedded.line.php)), L:(source.css - (meta.embedded.block.php | meta.embedded.line.php))';

    const injections = grammar.injections;
    const injection = injections[oldInjectionKey];
    if (!injection) {
        throw new Error('Can not find PHP injection to patch');
    }
    delete injections[oldInjectionKey];
    injections[newInjectionKey] = injection;
}

function includeDerivativeHtml(grammar: Grammar) {
    grammar.patterns.forEach((pattern) => {
        if (pattern.include === 'text.html.basic') {
            pattern.include = 'text.html.derivative';
        }
    });
}

// Workaround for https://github.com/microsoft/vscode/issues/40279
// and https://github.com/microsoft/vscode-textmate/issues/59
function fixBadRegex(grammar: Grammar) {
    function fail(msg: string): never {
        throw new Error(`fixBadRegex callback couldn't patch ${msg}. It may be obsolete`);
    }

    const scopeResolution = grammar.repository['scope-resolution'];
    if (scopeResolution) {
        const match = scopeResolution.patterns[0].match;
        if (match === '(?i)([a-z_\\x{7f}-\\x{10ffff}\\\\][a-z0-9_\\x{7f}-\\x{10ffff}\\\\]*)(?=\\s*::)') {
            scopeResolution.patterns[0].match =
                '([A-Za-z_\\x{7f}-\\x{10ffff}\\\\][A-Za-z0-9_\\x{7f}-\\x{10ffff}\\\\]*)(?=\\s*::)';
        } else {
            fail('scope-resolution.match');
        }
    } else {
        fail('scope-resolution');
    }

    const functionCall = grammar.repository['function-call'];
    if (functionCall) {
        const begin0 = functionCall.patterns[0].begin;
        if (
            begin0 ===
            '(?xi)\n(\n  \\\\?(?<![a-z0-9_\\x{7f}-\\x{10ffff}])                            # Optional root namespace\n  [a-z_\\x{7f}-\\x{10ffff}][a-z0-9_\\x{7f}-\\x{10ffff}]*          # First namespace\n  (?:\\\\[a-z_\\x{7f}-\\x{10ffff}][a-z0-9_\\x{7f}-\\x{10ffff}]*)+ # Additional namespaces\n)\\s*(\\()'
        ) {
            functionCall.patterns[0].begin =
                '(?x)\n(\n  \\\\?(?<![a-zA-Z0-9_\\x{7f}-\\x{10ffff}])                            # Optional root namespace\n  [a-zA-Z_\\x{7f}-\\x{10ffff}][a-zA-Z0-9_\\x{7f}-\\x{10ffff}]*          # First namespace\n  (?:\\\\[a-zA-Z_\\x{7f}-\\x{10ffff}][a-zA-Z0-9_\\x{7f}-\\x{10ffff}]*)+ # Additional namespaces\n)\\s*(\\()';
        } else {
            fail('function-call.begin0');
        }

        const begin1 = functionCall.patterns[1].begin;
        if (
            begin1 ===
            '(?i)(\\\\)?(?<![a-z0-9_\\x{7f}-\\x{10ffff}])([a-z_\\x{7f}-\\x{10ffff}][a-z0-9_\\x{7f}-\\x{10ffff}]*)\\s*(\\()'
        ) {
            functionCall.patterns[1].begin =
                '(\\\\)?(?<![a-zA-Z0-9_\\x{7f}-\\x{10ffff}])([a-zA-Z_\\x{7f}-\\x{10ffff}][a-zA-Z0-9_\\x{7f}-\\x{10ffff}]*)\\s*(\\()';
        } else {
            fail('function-call.begin1');
        }
    } else {
        fail('function-call');
    }
}

function patchHtml(grammar: Grammar): void {
    let count = 0;
    visit(grammar.repository, (rule, key) => {
        if (key !== 'endCaptures') {
            return;
        }
        const captures = rule as Record<string, Pattern>;
        if (captures[0]?.name !== 'punctuation.definition.string.end.html') {
            for (const capture of Object.values(captures)) {
                if (capture.name === 'source.js' || capture.name === 'source.css') {
                    capture.name += '-ignored-vscode';
                    count++;
                }
            }
        }
    });
    if (count !== 2) {
        console.warn(`Expected 2 HTML capture patches, applied ${count}`);
    }
}

function patchDerivative(grammar: Grammar): void {
    let count = 0;
    for (const pattern of grammar.patterns) {
        if (
            pattern.name === 'meta.tag.other.unrecognized.html.derivative' &&
            pattern.begin === '(</?)(\\w[^\\s>]*)(?<!/)'
        ) {
            pattern.begin = '(</?)(\\w[^\\s<>]*)(?<!/)';
            count++;
        }
    }
    if (count !== 1) {
        console.warn(`Expected 1 HTML derivative patch, applied ${count}`);
    }
}

function patchRazor(grammar: Grammar): void {
    grammar.scopeName = 'text.html.cshtml';
    let count = 0;
    visit([grammar.repository, grammar.patterns], (rule) => {
        if (typeof rule.include === 'string' && rule.include.startsWith('text.html.basic')) {
            rule.include = 'text.html.derivative';
            count++;
        }
    });
    if (count !== 4) {
        console.warn(`Expected 4 Razor patches, applied ${count}`);
    }
}

const extension = basename(process.cwd());
process.chdir(join(import.meta.dirname, '../src/vs/workbench/services/language/media', extension));
switch (extension) {
    case 'cpp':
        await update(
            'jeff-hykin/better-c-syntax',
            'autogenerated/c.tmLanguage.json',
            './syntaxes/c.tmLanguage.json',
            undefined
        );
        for (const name of ['cpp', 'cpp.embedded.macro']) {
            await update(
                'jeff-hykin/better-cpp-syntax',
                `autogenerated/${name}.tmLanguage.json`,
                `./syntaxes/${name}.tmLanguage.json`,
                undefined
            );
        }
        await update(
            'NVIDIA/cuda-cpp-grammar',
            'syntaxes/cuda-cpp.tmLanguage.json',
            './syntaxes/cuda-cpp.tmLanguage.json',
            undefined
        );
        await update(
            'textmate/c.tmbundle',
            'Syntaxes/Platform.tmLanguage',
            './syntaxes/platform.tmLanguage.json',
            undefined
        );
        break;
    case 'git-base':
        await update(
            'walles/git-commit-message-plus',
            'syntaxes/git-commit.tmLanguage.json',
            './syntaxes/git-commit.tmLanguage.json',
            undefined,
            'main'
        );
        await update(
            'textmate/git.tmbundle',
            'Syntaxes/Git%20Rebase%20Message.tmLanguage',
            './syntaxes/git-rebase.tmLanguage.json',
            undefined
        );
        break;
    case 'html':
        await update('textmate/html.tmbundle', 'Syntaxes/HTML.plist', './syntaxes/html.tmLanguage.json', patchHtml);
        await update(
            'textmate/html.tmbundle',
            'Syntaxes/HTML%20%28Derivative%29.tmLanguage',
            './syntaxes/html-derivative.tmLanguage.json',
            patchDerivative
        );
        break;
    case 'json': {
        const repo = 'microsoft/vscode-JSON.tmLanguage';
        await update(repo, 'JSON.tmLanguage', './syntaxes/JSON.tmLanguage.json', undefined);
        await update(repo, 'JSON.tmLanguage', './syntaxes/JSONC.tmLanguage.json', (grammar: Grammar) =>
            renameScope(grammar, 'JSON with Comments', /\.json/g, '.json.comments')
        );
        await update(repo, 'JSON.tmLanguage', './syntaxes/JSONL.tmLanguage.json', (grammar: Grammar) =>
            renameScope(grammar, 'JSON Lines', /\.json/g, '.json.lines')
        );
        break;
    }
    case 'latex':
        for (const name of ['Bibtex', 'LaTeX', 'TeX', 'cpp-grammar-bailout', 'markdown-latex-combined']) {
            const path = `syntaxes/${name}.tmLanguage.json`;
            await update('jlelong/vscode-latex-basics', path, path, undefined, 'main');
        }
        break;
    case 'less':
        await update(
            'radium-v/Better-Less',
            'Syntaxes/Better%20Less.tmLanguage',
            './syntaxes/less.tmLanguage.json',
            (grammar: Grammar) => {
                grammar.name = 'Less';
                grammar.scopeName = 'source.css.less';
            }
        );
        break;
    case 'objective-c':
        await update(
            'jeff-hykin/better-objcpp-syntax',
            'autogenerated/objcpp.tmLanguage.json',
            './syntaxes/objective-c++.tmLanguage.json',
            undefined
        );
        await update(
            'jeff-hykin/better-objc-syntax',
            'autogenerated/objc.tmLanguage.json',
            './syntaxes/objective-c.tmLanguage.json',
            undefined
        );
        break;
    case 'php':
        await update(
            'KapitanOczywisty/language-php',
            'grammars/php.cson',
            './syntaxes/php.tmLanguage.json',
            fixBadRegex
        );
        await update(
            'KapitanOczywisty/language-php',
            'grammars/html.cson',
            './syntaxes/html.tmLanguage.json',
            (grammar: Grammar) => {
                adaptInjectionScope(grammar);
                includeDerivativeHtml(grammar);
            }
        );
        break;
    case 'razor':
        await update(
            'dotnet/roslyn',
            'src/Razor/src/Razor/src/Microsoft.VisualStudio.RazorExtension/EmbeddedGrammars/aspnetcorerazor.tmLanguage.json',
            './syntaxes/cshtml.tmLanguage.json',
            patchRazor,
            'main'
        );
        break;
    case 'rust':
        await update(
            'dustypomerleau/rust-syntax',
            'syntaxes/rust.tmLanguage.json',
            './syntaxes/rust.tmLanguage.json',
            undefined,
            'main'
        );
        break;
    case 'sql':
        await update(
            'microsoft/vscode-mssql',
            'extensions/mssql/syntaxes/SQL.plist',
            './syntaxes/sql.tmLanguage.json',
            undefined,
            'main'
        );
        break;
    case 'typescript-basics': {
        const repo = 'microsoft/TypeScript-TmLanguage';
        await update(repo, 'TypeScript.tmLanguage', './syntaxes/TypeScript.tmLanguage.json', patchTypeScript);
        await update(repo, 'TypeScriptReact.tmLanguage', './syntaxes/TypeScriptReact.tmLanguage.json', patchTypeScript);
        for (const [name, scope] of [
            ['JavaScript', '.js'],
            ['JavaScriptReact', '.js.jsx']
        ]) {
            await update(
                repo,
                'TypeScriptReact.tmLanguage',
                `../javascript/syntaxes/${name}.tmLanguage.json`,
                (grammar: Grammar) => {
                    patchTypeScript(grammar);
                    grammar.fileTypes = ['.js', '.jsx', '.es6', '.mjs', '.cjs'];
                    renameScope(grammar, 'JavaScript (with React support)', /\.tsx/g, scope);
                }
            );
        }
        break;
    }
    case 'yaml':
        for (const name of ['yaml-1.0', 'yaml-1.1', 'yaml-1.2', 'yaml-1.3', 'yaml-embedded', 'yaml']) {
            const path = `syntaxes/${name}.tmLanguage.json`;
            await update('RedCMD/YAML-Syntax-Highlighter', path, `./${path}`, undefined, 'main');
        }
        break;
    default:
        throw new Error(`No grammar updater for ${extension}`);
}
