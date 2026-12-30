/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as Proto from './protocol';

const kinds = {
    alias: 'alias',
    callSignature: 'call',
    class: 'class',
    const: 'const',
    constructorImplementation: 'constructor',
    constructSignature: 'construct',
    directory: 'directory',
    enum: 'enum',
    enumMember: 'enum member',
    externalModuleName: 'external module name',
    function: 'function',
    indexSignature: 'index',
    interface: 'interface',
    keyword: 'keyword',
    let: 'let',
    localFunction: 'local function',
    localVariable: 'local var',
    method: 'method',
    memberGetAccessor: 'getter',
    memberSetAccessor: 'setter',
    memberVariable: 'property',
    module: 'module',
    primitiveType: 'primitive type',
    script: 'script',
    type: 'type',
    variable: 'var',
    warning: 'warning',
    string: 'string',
    parameter: 'parameter',
    typeParameter: 'type parameter'
} as const satisfies Record<string, `${Proto.ScriptElementKind}`>;

export const Kind = kinds as {
    readonly [K in keyof typeof kinds]: Extract<Proto.ScriptElementKind, (typeof kinds)[K]>;
};

export class DiagnosticCategory {
    public static readonly error = 'error';
    public static readonly warning = 'warning';
    public static readonly suggestion = 'suggestion';
}

export class KindModifiers {
    public static readonly optional = 'optional';
    public static readonly deprecated = 'deprecated';
    public static readonly color = 'color';

    public static readonly dtsFile = '.d.ts';
    public static readonly tsFile = '.ts';
    public static readonly tsxFile = '.tsx';
    public static readonly jsFile = '.js';
    public static readonly jsxFile = '.jsx';
    public static readonly jsonFile = '.json';

    public static readonly fileExtensionKindModifiers = [
        KindModifiers.dtsFile,
        KindModifiers.tsFile,
        KindModifiers.tsxFile,
        KindModifiers.jsFile,
        KindModifiers.jsxFile,
        KindModifiers.jsonFile
    ];
}

export class DisplayPartKind {
    public static readonly functionName = 'functionName';
    public static readonly methodName = 'methodName';
    public static readonly parameterName = 'parameterName';
    public static readonly propertyName = 'propertyName';
    public static readonly punctuation = 'punctuation';
    public static readonly text = 'text';
}

export const EventName = {
    syntaxDiag: 'syntaxDiag',
    semanticDiag: 'semanticDiag',
    suggestionDiag: 'suggestionDiag',
    regionSemanticDiag: 'regionSemanticDiag',
    configFileDiag: 'configFileDiag',
    telemetry: 'telemetry',
    projectLanguageServiceState: 'projectLanguageServiceState',
    projectsUpdatedInBackground: 'projectsUpdatedInBackground',
    beginInstallTypes: 'beginInstallTypes',
    endInstallTypes: 'endInstallTypes',
    typesInstallerInitializationFailed: 'typesInstallerInitializationFailed',
    surveyReady: 'surveyReady',
    projectLoadingStart: 'projectLoadingStart',
    projectLoadingFinish: 'projectLoadingFinish',
    createFileWatcher: 'createFileWatcher',
    createDirectoryWatcher: 'createDirectoryWatcher',
    closeFileWatcher: 'closeFileWatcher',
    requestCompleted: 'requestCompleted'
} as const;

export enum OrganizeImportsMode {
    All = 'All',
    SortAndCombine = 'SortAndCombine',
    RemoveUnused = 'RemoveUnused'
}
