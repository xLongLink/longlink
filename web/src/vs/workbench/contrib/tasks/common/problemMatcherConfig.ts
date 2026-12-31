/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Types from '@vswork/core/common/types.js';

export interface IProblemPattern {
    /**
     * The regular expression to find a problem in the console output of an
     * executed task.
     */
    regexp?: string;

    /**
     * Whether the pattern matches a whole file, or a location (file/line)
     *
     * The default is to match for a location. Only valid on the
     * first problem pattern in a multi line problem matcher.
     */
    kind?: string;

    /**
     * The match group index of the filename.
     * If omitted 1 is used.
     */
    file?: number;

    /**
     * The match group index of the problem's location. Valid location
     * patterns are: (line), (line,column) and (startLine,startColumn,endLine,endColumn).
     * If omitted the line and column properties are used.
     */
    location?: number;

    /**
     * The match group index of the problem's line in the source file.
     *
     * Defaults to 2.
     */
    line?: number;

    /**
     * The match group index of the problem's column in the source file.
     *
     * Defaults to 3.
     */
    column?: number;

    /**
     * The match group index of the problem's end line in the source file.
     *
     * Defaults to undefined. No end line is captured.
     */
    endLine?: number;

    /**
     * The match group index of the problem's end column in the source file.
     *
     * Defaults to undefined. No end column is captured.
     */
    endColumn?: number;

    /**
     * The match group index of the problem's severity.
     *
     * Defaults to undefined. In this case the problem matcher's severity
     * is used.
     */
    severity?: number;

    /**
     * The match group index of the problem's code.
     *
     * Defaults to undefined. No code is captured.
     */
    code?: number;

    /**
     * The match group index of the message. If omitted it defaults
     * to 4 if location is specified. Otherwise it defaults to 5.
     */
    message?: number;

    /**
     * Specifies if the last pattern in a multi line problem matcher should
     * loop as long as it does match a line consequently. Only valid on the
     * last problem pattern in a multi line problem matcher.
     */
    loop?: boolean;
}

export interface ICheckedProblemPattern extends IProblemPattern {
    /**
     * The regular expression to find a problem in the console output of an
     * executed task.
     */
    regexp: string;
}
export const CheckedProblemPattern = {
    is(value: unknown): value is ICheckedProblemPattern {
        const candidate: IProblemPattern = value as IProblemPattern;
        return candidate && Types.isString(candidate.regexp);
    }
};

export interface INamedProblemPattern extends IProblemPattern {
    /**
     * The name of the problem pattern.
     */
    name: string;

    /**
     * A human readable label
     */
    label?: string;
}
export const NamedProblemPattern = {
    is(value: unknown): value is INamedProblemPattern {
        const candidate: INamedProblemPattern = value as INamedProblemPattern;
        return candidate && Types.isString(candidate.name);
    }
};

export interface INamedCheckedProblemPattern extends INamedProblemPattern {
    /**
     * The regular expression to find a problem in the console output of an
     * executed task.
     */
    regexp: string;
}
export const NamedCheckedProblemPattern = {
    is(value: unknown): value is INamedCheckedProblemPattern {
        const candidate: INamedProblemPattern = value as INamedProblemPattern;
        return candidate && NamedProblemPattern.is(candidate) && Types.isString(candidate.regexp);
    }
};

export type MultiLineProblemPattern = IProblemPattern[];
export const MultiLineProblemPattern = {
    is(value: unknown): value is MultiLineProblemPattern {
        return Array.isArray(value);
    }
};

export type MultiLineCheckedProblemPattern = ICheckedProblemPattern[];
export const MultiLineCheckedProblemPattern = {
    is(value: unknown): value is MultiLineCheckedProblemPattern {
        if (!MultiLineProblemPattern.is(value)) {
            return false;
        }
        for (const element of value) {
            if (!CheckedProblemPattern.is(element)) {
                return false;
            }
        }
        return true;
    }
};

export interface INamedMultiLineCheckedProblemPattern {
    /**
     * The name of the problem pattern.
     */
    name: string;

    /**
     * A human readable label
     */
    label?: string;

    /**
     * The actual patterns
     */
    patterns: MultiLineCheckedProblemPattern;
}
export const NamedMultiLineCheckedProblemPattern = {
    is(value: unknown): value is INamedMultiLineCheckedProblemPattern {
        const candidate = value as INamedMultiLineCheckedProblemPattern;
        return (
            candidate &&
            Types.isString(candidate.name) &&
            Array.isArray(candidate.patterns) &&
            MultiLineCheckedProblemPattern.is(candidate.patterns)
        );
    }
};

export type NamedProblemPatterns = (INamedProblemPattern | INamedMultiLineCheckedProblemPattern)[];

/**
 * A watching pattern
 */
export interface IWatchingPattern {
    /**
     * The actual regular expression
     */
    regexp?: string;

    /**
     * The match group index of the filename. If provided the expression
     * is matched for that file only.
     */
    file?: number;
}

/**
 * A description to track the start and end of a watching task.
 */
export interface IBackgroundMonitor {
    /**
     * If set to true the watcher starts in active mode. This is the
     * same as outputting a line that matches beginsPattern when the
     * task starts.
     */
    activeOnStart?: boolean;

    /**
     * If matched in the output the start of a watching task is signaled.
     */
    beginsPattern?: string | IWatchingPattern;

    /**
     * If matched in the output the end of a watching task is signaled.
     */
    endsPattern?: string | IWatchingPattern;
}

/**
 * A description of a problem matcher that detects problems
 * in build output.
 */
export interface ProblemMatcher {
    /**
     * The name of a base problem matcher to use. If specified the
     * base problem matcher will be used as a template and properties
     * specified here will replace properties of the base problem
     * matcher
     */
    base?: string;

    /**
     * The owner of the produced VSCode problem. This is typically
     * the identifier of a VSCode language service if the problems are
     * to be merged with the one produced by the language service
     * or a generated internal id. Defaults to the generated internal id.
     */
    owner?: string;

    /**
     * A human-readable string describing the source of this problem.
     * E.g. 'typescript' or 'super lint'.
     */
    source?: string;

    /**
     * Specifies to which kind of documents the problems found by this
     * matcher are applied. Valid values are:
     *
     *   "allDocuments": problems found in all documents are applied.
     *   "openDocuments": problems found in documents that are open
     *   are applied.
     *   "closedDocuments": problems found in closed documents are
     *   applied.
     */
    applyTo?: string;

    /**
     * The severity of the VSCode problem produced by this problem matcher.
     *
     * Valid values are:
     *   "error": to produce errors.
     *   "warning": to produce warnings.
     *   "info": to produce infos.
     *
     * The value is used if a pattern doesn't specify a severity match group.
     * Defaults to "error" if omitted.
     */
    severity?: string;

    /**
     * Defines how filename reported in a problem pattern
     * should be read. Valid values are:
     *  - "absolute": the filename is always treated absolute.
     *  - "relative": the filename is always treated relative to
     *    the current working directory. This is the default.
     *  - ["relative", "path value"]: the filename is always
     *    treated relative to the given path value.
     *  - "autodetect": the filename is treated relative to
     *    the current workspace directory, and if the file
     *    does not exist, it is treated as absolute.
     *  - ["autodetect", "path value"]: the filename is treated
     *    relative to the given path value, and if it does not
     *    exist, it is treated as absolute.
     *  - ["search", { include?: "" | []; exclude?: "" | [] }]: The filename
     *    needs to be searched under the directories named by the "include"
     *    property and their nested subdirectories. With "exclude" property
     *    present, the directories should be removed from the search. When
     *    `include` is not unprovided, the current workspace directory should
     *    be used as the default.
     */
    fileLocation?: Types.SingleOrMany<string> | ['search', SearchFileLocationArgs];

    /**
     * The name of a predefined problem pattern, the inline definition
     * of a problem pattern or an array of problem patterns to match
     * problems spread over multiple lines.
     */
    pattern?: string | Types.SingleOrMany<IProblemPattern>;

    /**
     * A regular expression signaling that a watched tasks begins executing
     * triggered through file watching.
     */
    watchedTaskBeginsRegExp?: string;

    /**
     * A regular expression signaling that a watched tasks ends executing.
     */
    watchedTaskEndsRegExp?: string;

    /**
     * @deprecated Use background instead.
     */
    watching?: IBackgroundMonitor;
    background?: IBackgroundMonitor;
}

export type SearchFileLocationArgs = { include?: Types.SingleOrMany<string>; exclude?: Types.SingleOrMany<string> };

export type ProblemMatcherType = string | ProblemMatcher | Array<string | ProblemMatcher>;

export interface INamedProblemMatcher extends ProblemMatcher {
    /**
     * This name can be used to refer to the
     * problem matcher from within a task.
     */
    name: string;

    /**
     * A human readable label.
     */
    label?: string;
}

export function isNamedProblemMatcher(value: ProblemMatcher): value is INamedProblemMatcher {
    return Types.isString((<INamedProblemMatcher>value).name);
}
