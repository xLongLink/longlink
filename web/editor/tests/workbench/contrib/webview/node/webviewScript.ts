/* SPDX-License-Identifier: MIT */

// Electron renderers lack node:vm. Only run the repository's webview fixtures.
interface WebviewScriptConstructor extends FunctionConstructor {
    new (...args: string[]): (...values: unknown[]) => unknown;
}

export function runWebviewScript(source: string, bindings: Record<string, unknown>): unknown {
    const script = new (Function as WebviewScriptConstructor)(...Object.keys(bindings), source);
    return script(...Object.values(bindings));
}
