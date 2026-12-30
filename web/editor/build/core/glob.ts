/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

function hiddenSegments(path: string): number {
    return path.match(/(^|\/)\./g)?.length ?? 0;
}

/**
 * The last matching pattern wins. Bun.Glob includes hidden paths, so when dot is false
 * each hidden segment must have a corresponding explicit dot in the pattern.
 */
export function createGlobFilter(globs: readonly string[], dot = true): (file: string) => boolean {
    const matchers = globs
        .map((glob) => {
            const negated = glob.startsWith('!');
            const pattern = negated ? glob.slice(1) : glob;
            return { negated, matcher: new Bun.Glob(pattern), hidden: dot ? 0 : hiddenSegments(pattern) };
        })
        .reverse();
    return (file) => {
        const hidden = dot ? 0 : hiddenSegments(file);
        for (const { negated, matcher, hidden: required } of matchers) {
            if (hidden === required && matcher.match(file)) return !negated;
        }
        return false;
    };
}
