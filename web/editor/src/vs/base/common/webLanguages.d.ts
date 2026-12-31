/* SPDX-License-Identifier: MIT */

export { getLanguageService as htmlService } from 'vscode-html-languageservice';
export { getCSSLanguageService, getLESSLanguageService, getSCSSLanguageService } from 'vscode-css-languageservice';
export { getLanguageService as jsonService } from 'vscode-json-languageservice';
export { TextDocument } from 'vscode-languageserver-textdocument';
export * as emmet from '@vscode/emmet-helper';
export { getDocumentRegions } from './webLanguages/embeddedSupport.js';
export { getDocumentContext } from './webLanguages/documentContext.js';
export { isRecord, isValidNPMName, registryPackage, stringField } from './webLanguages/npmViewParser.js';
