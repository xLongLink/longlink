import * as React from 'react';
import { transform } from 'sucrase';
import * as components from './index';

type ViewComponent = React.ComponentType<{ params: Readonly<Record<string, string>> }>;

/** Compiles authored source for evaluation inside the sandbox, never the Platform module graph. */
export function compileView(source: string): ViewComponent {
    const code = transform(source, {
        transforms: ['jsx', 'imports'],
        jsxRuntime: 'classic',
        jsxPragma: '__jsx',
        jsxFragmentPragma: '__fragment',
        production: true
    }).code;
    const bindings = { __jsx: React.createElement, __fragment: React.Fragment, ...components };
    const module = { exports: {} };

    // oxlint-disable-next-line typescript/no-implied-eval -- Production calls this only inside the opaque-origin sandbox.
    const evaluate = new Function(
        'module',
        'exports',
        ...Object.keys(bindings),
        `${code}\nreturn module.exports.default;`
    );
    // oxlint-disable-next-line typescript/no-unsafe-call -- The Function constructor exposes no signature for the generated sandbox module.
    const component: unknown = evaluate(module, module.exports, ...Object.values(bindings));

    if (typeof component !== 'function') throw new Error('A View must export a component as default');

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only callability can be checked before React renders the sandbox export.
    return component as ViewComponent;
}
