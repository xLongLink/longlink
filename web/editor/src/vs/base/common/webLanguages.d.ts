/* SPDX-License-Identifier: MIT */

export { getLanguageService as htmlService } from 'vscode-html-languageservice';
export { getCSSLanguageService, getLESSLanguageService, getSCSSLanguageService } from 'vscode-css-languageservice';
export { getLanguageService as jsonService } from 'vscode-json-languageservice';
export { TextDocument } from 'vscode-languageserver-textdocument';
export * as emmet from '@vscode/emmet-helper';
export { getDocumentRegions } from '../../../../extensions/html-language-features/server/src/modes/embeddedSupport.js';
export { getDocumentContext } from '../../../../extensions/html-language-features/server/src/utils/documentContext.js';
export { isRecord, isValidNPMName, registryPackage, stringField } from '../../../../extensions/npm/src/features/npmViewParser.js';
