import * as React from 'react';
import { transform } from 'sucrase';

import * as components from './index';
import { loadModule } from './module';

type ViewComponent = React.ComponentType<{ params: Readonly<Record<string, string>> }>;
export interface CompileOptions {
    load?: typeof loadModule;
    signal?: AbortSignal;
}

function isComponent(value: unknown): value is ViewComponent {
    return typeof value === 'function';
}

/** Compiles authored source for evaluation inside the sandbox, never the Platform module graph. */
export async function compileView(
    source: string,
    { load = loadModule, signal }: CompileOptions = {}
): Promise<ViewComponent> {
    const { code } = transform(source, {
        transforms: ['jsx', 'imports'],
        jsxRuntime: 'classic',
        jsxPragma: '__jsx',
        jsxFragmentPragma: '__fragment',
        production: true
    });
    const bindings = { __jsx: React.createElement, __fragment: React.Fragment, ...components };
    const parameters = ['module', 'exports', ...Object.keys(bindings)].join(',');
    const script = `export default function(${parameters}) {\n${code}\nreturn module.exports.default;\n}`;
    const evaluate = await loadEvaluator(script, load);
    signal?.throwIfAborted();
    const exports = {};
    const component: unknown = evaluate({ exports }, exports, ...Object.values(bindings));
    if (!isComponent(component)) throw new Error('A View must export a component as default');
    return component;
}

type Evaluator = (...args: unknown[]) => unknown;

function isEvaluator(value: unknown): value is Evaluator {
    return typeof value === 'function';
}

async function loadEvaluator(script: string, load: typeof loadModule) {
    const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    try {
        const loaded = await load(url);
        if (loaded === null || typeof loaded !== 'object' || !('default' in loaded) || !isEvaluator(loaded.default)) {
            throw new Error('Invalid View module');
        }
        return loaded.default;
    } finally {
        URL.revokeObjectURL(url);
    }
}
