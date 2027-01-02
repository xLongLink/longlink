import type { Uri } from 'monaco-editor';

import type { IAction } from '@/base/common/actions.js';
import type { CancellationToken } from '@/base/common/cancellation.js';
import type { IContinueProcessingPredicate, IDiffChange, IDiffResult, ISequence } from '@/base/common/diff/diff.js';
import type {
    ILayout2DOptions,
    ILayout2DResult,
    ILayoutAnchor,
    ILayoutResult,
    IRect
} from '@/base/common/layout.js';
import type { IPreparedQuery, IPreparedQueryPiece } from '@/base/common/fuzzyScorer.js';
import type { IRelativePattern } from '@/base/common/glob.js';
import type { NormalizedTfIdfScore, TfIdfDocument, TfIdfScore } from '@/base/common/tfIdf.js';

export {
    Position,
    Range,
    Selection,
    SelectionDirection,
    type IPosition,
    type IRange,
    type ISelection
} from 'monaco-editor';
export { Uri as URI, type UriComponents } from 'monaco-editor';
export function uriToFsPath(uri: Uri, keepDriveLetterCasing: boolean): string;
type MonacoPath = Omit<typeof import('node:path').posix, 'matchesGlob' | 'posix' | 'win32'> & {
    posix: MonacoPath;
    win32: MonacoPath;
};
export const posix: MonacoPath;
export const win32: MonacoPath;

export enum LayoutAnchorMode {
    AVOID,
    ALIGN
}
export function layout(viewportSize: number, viewSize: number, anchor: ILayoutAnchor): ILayoutResult;
export function layout2d(
    viewport: IRect,
    view: Pick<IRect, 'width' | 'height'>,
    anchor: IRect,
    options?: ILayout2DOptions
): ILayout2DResult;

export class StringDiffSequence implements ISequence {
    constructor(source: string);
    getElements(): Int32Array;
}
export class LcsDiff {
    constructor(original: ISequence, modified: ISequence, predicate?: IContinueProcessingPredicate | null);
    ComputeDiff(pretty: boolean): IDiffResult;
}
export function stringDiff(original: string, modified: string, pretty: boolean): IDiffChange[];
export class DiffChange implements IDiffChange {
    constructor(originalStart: number, originalLength: number, modifiedStart: number, modifiedLength: number);
    originalStart: number;
    originalLength: number;
    modifiedStart: number;
    modifiedLength: number;
    getOriginalEnd(): number;
    getModifiedEnd(): number;
}

export function getKoreanAltChars(code: number): ArrayLike<number> | undefined;
export function tryNormalizeToBase(value: string): string;
export function compareAnything(one: string, other: string, lookFor: string): number;
export function compareByPrefix(one: string, other: string, lookFor: string): number;
export function compareFileNames(one: string | null, other: string | null, caseSensitive?: boolean): number;

export const ARRAY_HASH_SEED: number;
export const OBJECT_HASH_SEED: number;
export function hash<T>(obj: T extends ArrayBufferLike | ArrayBufferView ? never : T): number;
export function doHash(obj: unknown, hashVal: number): number;
export function numberHash(value: number, hashVal: number): number;
export function stringHash(value: string, hashVal: number): number;
export function prepareQuery(original: string): IPreparedQuery;
export function pieceToQuery(piece: IPreparedQueryPiece | IPreparedQueryPiece[]): IPreparedQuery;
export class StringSHA1 {
    update(value: string): void;
    digest(): string;
}

type ResourceKey = (resource: Uri) => string;
export class ResourceMap<T> extends Map<Uri, T> {
    constructor(toKey?: ResourceKey);
    constructor(other: ResourceMap<T> | readonly (readonly [Uri, T])[], toKey?: ResourceKey);
}
export class ResourceSet extends Set<Uri> {
    constructor(toKey?: ResourceKey);
    constructor(entries: readonly Uri[], toKey?: ResourceKey);
}

interface KeyIterator<K> {
    reset(key: K): this;
    next(): this;
    hasNext(): boolean;
    cmp(segment: string): number;
    value(): string;
}

export const StringIterator: new () => KeyIterator<string>;
export const ConfigKeysIterator: new (caseSensitive?: boolean) => KeyIterator<string>;
export type PathIterator = KeyIterator<string>;
export const PathIterator: new (splitOnBackslash?: boolean, caseSensitive?: boolean) => PathIterator;
export const UriIterator: new (
    ignorePathCasing: (key: Uri) => boolean,
    ignoreQueryAndFragment: (key: Uri) => boolean
) => KeyIterator<Uri>;

export class TernarySearchTree<K, V> {
    static forUris<V>(
        ignorePathCasing?: (key: Uri) => boolean,
        ignoreQueryAndFragment?: (key: Uri) => boolean
    ): TernarySearchTree<Uri, V>;
    static forStrings<V>(): TernarySearchTree<string, V>;
    static forConfigKeys<V>(): TernarySearchTree<string, V>;
    constructor(segments: KeyIterator<K>);
    clear(): void;
    set(key: K, element: V): V | undefined;
    get(key: K): V | undefined;
    has(key: K): boolean;
    delete(key: K): void;
    deleteSuperstr(key: K): void;
    findSubstr(key: K): V | undefined;
    findSuperstr(key: K): IterableIterator<[K, V]> | undefined;
    forEach(callback: (value: V, key: K) => unknown): void;
    [Symbol.iterator](): IterableIterator<[K, V]>;
}
export class TfIdfCalculator {
    calculateScores(query: string, token: CancellationToken): TfIdfScore[];
    updateDocuments(documents: readonly TfIdfDocument[]): this;
    deleteDocument(key: string): void;
}
export function normalizeTfIdfScores(scores: TfIdfScore[]): NormalizedTfIdfScore[];

export class CharacterClassifier<T extends number> {
    constructor(defaultValue: T);
    set(charCode: number, value: T): void;
    get(charCode: number): T;
    clear(): void;
}
export class CharacterSet {
    add(charCode: number): void;
    has(charCode: number): boolean;
    clear(): void;
}
export class StringBuilder {
    constructor(capacity: number);
    reset(): void;
    build(): string;
    appendCharCode(code: number): void;
    appendASCIICharCode(code: number): void;
    appendString(str: string): void;
}
export function getPlatformTextDecoder(): TextDecoder;
export function decodeUTF16LE(source: Uint8Array, offset: number, len: number): string;
export class TextChange {
    constructor(oldPosition: number, oldText: string, newPosition: number, newText: string);
    readonly oldPosition: number;
    readonly oldText: string;
    readonly oldLength: number;
    readonly oldEnd: number;
    readonly newPosition: number;
    readonly newText: string;
    readonly newLength: number;
    readonly newEnd: number;
    writeSize(): number;
    write(buffer: Uint8Array, offset: number): number;
    static read(buffer: Uint8Array, offset: number, dest: TextChange[]): number;
}
export function compressConsecutiveTextChanges(previous: TextChange[] | null, current: TextChange[]): TextChange[];

export class RGBA {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
    constructor(r: number, g: number, b: number, a?: number);
    static equals(a: RGBA, b: RGBA): boolean;
}
export class HSLA {
    readonly h: number;
    readonly s: number;
    readonly l: number;
    readonly a: number;
    constructor(h: number, s: number, l: number, a: number);
    static equals(a: HSLA, b: HSLA): boolean;
    static fromRGBA(rgba: RGBA): HSLA;
    static toRGBA(hsla: HSLA): RGBA;
}
export class HSVA {
    readonly h: number;
    readonly s: number;
    readonly v: number;
    readonly a: number;
    constructor(h: number, s: number, v: number, a: number);
    static equals(a: HSVA, b: HSVA): boolean;
    static fromRGBA(rgba: RGBA): HSVA;
    static toRGBA(hsva: HSVA): RGBA;
}
export class Color {
    static fromHex(hex: string): Color;
    static equals(a: Color | null, b: Color | null): boolean;
    readonly rgba: RGBA;
    get hsla(): HSLA;
    get hsva(): HSVA;
    constructor(arg: RGBA | HSLA | HSVA);
    equals(other: Color | null): boolean;
    getRelativeLuminance(): number;
    isLighter(): boolean;
    isLighterThan(another: Color): boolean;
    isDarkerThan(another: Color): boolean;
    lighten(factor: number): Color;
    darken(factor: number): Color;
    transparent(factor: number): Color;
    isTransparent(): boolean;
    isOpaque(): boolean;
    opposite(): Color;
    mix(color: Color, factor?: number): Color;
    makeOpaque(opaqueBackground: Color): Color;
    toString(): string;
    toNumber32Bit(): number;
    static getLighterColor(of: Color, relative: Color, factor?: number): Color;
    static getDarkerColor(of: Color, relative: Color, factor?: number): Color;
    static readonly white: Color;
    static readonly black: Color;
    static readonly red: Color;
    static readonly blue: Color;
    static readonly green: Color;
    static readonly cyan: Color;
    static readonly lightgrey: Color;
    static readonly transparent: Color;
    static readonly Format: {
        CSS: {
            formatRGB: (color: Color) => string;
            formatRGBA: (color: Color) => string;
            formatHSL: (color: Color) => string;
            formatHSLA: (color: Color) => string;
            formatHex: (color: Color) => string;
            formatHexA: (color: Color, compact?: boolean) => string;
            format: (color: Color) => string;
            parse: (css: string) => Color | null;
            parseHex: (hex: string) => Color | null;
        };
    };
}

export function trim(value: string, needle?: string): string;
export function ltrim(value: string, needle: string): string;
export function rtrim(value: string, needle: string): string;
export function compare(a: string, b: string): number;
export function compareSubstring(
    a: string,
    b: string,
    aStart?: number,
    aEnd?: number,
    bStart?: number,
    bEnd?: number
): number;
export const compareIgnoreCase: typeof compare;
export const compareSubstringIgnoreCase: typeof compareSubstring;
export function isAsciiDigit(code: number): boolean;
export function isLowerAsciiLetter(code: number): boolean;
export function isUpperAsciiLetter(code: number): boolean;
export function equalsIgnoreCase(a: string, b: string): boolean;
export function startsWithIgnoreCase(str: string, candidate: string): boolean;
export function endsWithIgnoreCase(str: string, candidate: string): boolean;
export function commonPrefixLength(a: string, b: string): number;
export function commonSuffixLength(a: string, b: string): number;
export function isHighSurrogate(code: number): boolean;
export function isLowSurrogate(code: number): boolean;
export function computeCodePoint(high: number, low: number): number;
export function isFullWidthCharacter(code: number): boolean;
export function isEmojiImprecise(code: number): boolean;

export type FuzzyScore = [score: number, wordStart: number, ...matches: number[]];
export const FuzzyScore: {
    readonly Default: FuzzyScore;
    isDefault(score?: FuzzyScore): score is [-100, 0];
};
export abstract class FuzzyScoreOptions {
    static default: FuzzyScoreOptions;
    readonly firstMatchCanBeWeak: boolean;
    readonly boostFullMatch: boolean;
}
export const fuzzyScore: FuzzyScorer;
export const fuzzyScoreGracefulAggressive: FuzzyScorer;
export function anyScore(
    pattern: string, lowPattern: string, patternPos: number, word: string, lowWord: string, wordPos: number
): FuzzyScore;
export function createMatches(score: FuzzyScore | undefined): IMatch[];
export function isPatternInWord(
    patternLow: string, patternPos: number, patternLen: number,
    wordLow: string, wordPos: number, wordLen: number, fillMinWordPosArr?: boolean
): boolean;
export function isUpper(code: number): boolean;
export const emptyMatches: IMatch[];
export function or(...filters: IFilter[]): IFilter;
export const matchesPrefix: IFilter;
export const matchesCamelCase: IFilter;
export const matchesContiguousSubString: IFilter;
export const matchesBaseContiguousSubString: IFilter;
export const matchesSubString: IFilter;
export const matchesFuzzy2: IFilter;
export function matchesFuzzy(word: string, target: string, enableSeparateSubstringMatching?: boolean): IMatch[] | null;
export function matchesWords(word: string, target: string, contiguous?: boolean): IMatch[] | null;

export interface IFilter {
    // Returns null if word doesn't match.
    (word: string, wordToMatchAgainst: string): IMatch[] | null;
}

export interface IMatch {
    start: number;
    end: number;
}

export interface FuzzyScorer {
    (
        pattern: string,
        lowPattern: string,
        patternPos: number,
        word: string,
        lowWord: string,
        wordPos: number,
        options?: FuzzyScoreOptions
    ): FuzzyScore | undefined;
}

export const GLOB_SPLIT: '/';
export const GLOBSTAR: '**';
export function isRelativePattern(obj: unknown): obj is IRelativePattern;
export function splitGlobAware(pattern: string, splitChar: string): string[];
export function getActionForAltMode(
    action: IAction,
    modifiers: { readonly altKey?: boolean; readonly shiftKey?: boolean }
): IAction;
export function toAction(props: {
    id: string;
    label: string;
    tooltip?: string;
    enabled?: boolean;
    checked?: boolean;
    class?: string;
    alt?: IAction;
    run(...args: unknown[]): unknown;
}): IAction;
