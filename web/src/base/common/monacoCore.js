// Workers share these primitives with the workbench and cannot load the standalone browser UI.
export { Position } from 'monaco-editor/editor/common/core/position.js';
export { Range } from 'monaco-editor/editor/common/core/range.js';
export { Selection } from 'monaco-editor/editor/common/core/selection.js';
export { SelectionDirection } from 'monaco-editor/editor/common/standalone/standaloneEnums.js';
export { posix, win32 } from 'monaco-editor/base/common/path.js';
export { URI, uriToFsPath } from 'monaco-editor/base/common/uri.js';
export { layout, layout2d, LayoutAnchorMode } from 'monaco-editor/base/common/layout.js';
export { StringDiffSequence, LcsDiff, stringDiff } from 'monaco-editor/base/common/diff/diff.js';
export { DiffChange } from 'monaco-editor/base/common/diff/diffChange.js';
export { getKoreanAltChars } from 'monaco-editor/base/common/naturalLanguage/korean.js';
export { tryNormalizeToBase } from 'monaco-editor/base/common/normalization.js';
export { ResourceMap, ResourceSet } from 'monaco-editor/base/common/map.js';
export { compareAnything, compareByPrefix, compareFileNames } from 'monaco-editor/base/common/comparers.js';
export {
    ARRAY_HASH_SEED, doHash, hash, numberHash, OBJECT_HASH_SEED, stringHash, StringSHA1
} from 'monaco-editor/base/common/hash.js';
export {
    ConfigKeysIterator, PathIterator, StringIterator, TernarySearchTree, UriIterator
} from 'monaco-editor/base/common/ternarySearchTree.js';
export {
    FuzzyScore, FuzzyScoreOptions, anyScore, createMatches, emptyMatches, fuzzyScore,
    fuzzyScoreGracefulAggressive, isPatternInWord, isUpper, matchesBaseContiguousSubString,
    matchesCamelCase, matchesContiguousSubString, matchesFuzzy, matchesFuzzy2, matchesPrefix,
    matchesSubString, matchesWords, or
} from 'monaco-editor/base/common/filters.js';
export { TextChange, compressConsecutiveTextChanges } from 'monaco-editor/editor/common/core/textChange.js';
export { CharacterClassifier, CharacterSet } from 'monaco-editor/editor/common/core/characterClassifier.js';
export { StringBuilder, decodeUTF16LE, getPlatformTextDecoder } from 'monaco-editor/editor/common/core/stringBuilder.js';
export { TfIdfCalculator, normalizeTfIdfScores } from 'monaco-editor/base/common/tfIdf.js';
export { Color, RGBA, HSLA, HSVA } from 'monaco-editor/base/common/color.js';
export {
    trim, ltrim, rtrim, compare, compareSubstring, compareIgnoreCase, compareSubstringIgnoreCase,
    isAsciiDigit, isLowerAsciiLetter, isUpperAsciiLetter, equalsIgnoreCase, startsWithIgnoreCase, endsWithIgnoreCase,
    commonPrefixLength, commonSuffixLength, isHighSurrogate, isLowSurrogate, computeCodePoint,
    isFullWidthCharacter, isEmojiImprecise
} from 'monaco-editor/base/common/strings.js';
export { prepareQuery, pieceToQuery } from 'monaco-editor/base/common/fuzzyScorer.js';
export { GLOB_SPLIT, GLOBSTAR, isRelativePattern, splitGlobAware } from 'monaco-editor/base/common/glob.js';
export { getActionForAltMode, toAction } from 'monaco-editor/base/common/actions.js';
