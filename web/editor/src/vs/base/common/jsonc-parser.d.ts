/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
	applyEdits, createScanner, findNodeAtLocation, findNodeAtOffset, format, getLocation, getNodePath,
	getNodeValue, modify, parseTree, ParseErrorCode, ScanError, SyntaxKind, visit,
	type Edit, type FormattingOptions, type JSONPath, type JSONScanner, type JSONVisitor, type Location,
	type Node, type NodeType, type ParseError, type ParseOptions, type Range, type Segment
} from 'jsonc-parser';
