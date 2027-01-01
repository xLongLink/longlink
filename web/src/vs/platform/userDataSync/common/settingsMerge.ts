/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { JSONVisitor, parse, visit } from '@/vs/base/common/json.js';
import { applyEdits, setProperty, withFormatting } from '@/vs/base/common/jsonEdit.js';
import { Edit, FormattingOptions, getEOL } from '@/vs/base/common/jsonFormatter.js';

import * as contentUtil from '@/vs/platform/userDataSync/common/content.js';
import { isSyncObject } from '@/vs/platform/userDataSync/common/syncData.js';

function readSettings(content: string) {
    const data: unknown = parse(content);
    return isSyncObject(data) ? data : undefined;
}

export function updateIgnoredSettings(
    targetContent: string,
    sourceContent: string,
    ignoredSettings: string[],
    formattingOptions: FormattingOptions
): string {
    if (ignoredSettings.length) {
        const sourceTree = parseSettings(sourceContent);
        const source = readSettings(sourceContent) ?? {};
        const target = readSettings(targetContent);
        if (!target) {
            return targetContent;
        }
        const settingsToAdd: INode[] = [];
        for (const key of ignoredSettings) {
            const sourceValue = source[key];
            const targetValue = target[key];

            // Remove in target
            if (sourceValue === undefined) {
                targetContent = contentUtil.edit(targetContent, [key], undefined, formattingOptions);
            }

            // Update in target
            else if (targetValue !== undefined) {
                targetContent = contentUtil.edit(targetContent, [key], sourceValue, formattingOptions);
            } else {
                settingsToAdd.push(findSettingNode(key, sourceTree)!);
            }
        }

        settingsToAdd.sort((a, b) => a.startOffset - b.startOffset);
        settingsToAdd.forEach(
            (s) => (targetContent = addSetting(s.setting!.key, sourceContent, targetContent, formattingOptions))
        );
    }
    return targetContent;
}

export function addSetting(
    key: string,
    sourceContent: string,
    targetContent: string,
    formattingOptions: FormattingOptions
): string {
    const source = readSettings(sourceContent) ?? {};
    const sourceTree = parseSettings(sourceContent);
    const targetTree = parseSettings(targetContent);
    const insertLocation = getInsertLocation(key, sourceTree, targetTree);
    return insertAtLocation(targetContent, key, source[key], insertLocation, targetTree, formattingOptions);
}

interface InsertLocation {
    index: number;
    insertAfter: boolean;
}

function getInsertLocation(key: string, sourceTree: INode[], targetTree: INode[]): InsertLocation {
    const sourceNodeIndex = sourceTree.findIndex((node) => node.setting?.key === key);

    const sourcePreviousNode: INode = sourceTree[sourceNodeIndex - 1];
    if (sourcePreviousNode) {
        /*
			Previous node in source is a setting.
			Find the same setting in the target.
			Insert it after that setting
		*/
        if (sourcePreviousNode.setting) {
            const targetPreviousSetting = findSettingNode(sourcePreviousNode.setting.key, targetTree);
            if (targetPreviousSetting) {
                /* Insert after target's previous setting */
                return { index: targetTree.indexOf(targetPreviousSetting), insertAfter: true };
            }
        }
        /* Previous node in source is a comment */
        else {
            const sourcePreviousSettingNode = findPreviousSettingNode(sourceNodeIndex, sourceTree);
            /*
				Source has a setting defined before the setting to be added.
				Find the same previous setting in the target.
				If found, insert before its next setting so that comments are retrieved.
				Otherwise, insert at the end.
			*/
            if (sourcePreviousSettingNode) {
                const targetPreviousSetting = findSettingNode(sourcePreviousSettingNode.setting!.key, targetTree);
                if (targetPreviousSetting) {
                    const targetNextSetting = findNextSettingNode(
                        targetTree.indexOf(targetPreviousSetting),
                        targetTree
                    );
                    const sourceCommentNodes = findNodesBetween(
                        sourceTree,
                        sourcePreviousSettingNode,
                        sourceTree[sourceNodeIndex]
                    );
                    if (targetNextSetting) {
                        const targetCommentNodes = findNodesBetween(
                            targetTree,
                            targetPreviousSetting,
                            targetNextSetting
                        );
                        const targetCommentNode = findLastMatchingTargetCommentNode(
                            sourceCommentNodes,
                            targetCommentNodes
                        );
                        if (targetCommentNode) {
                            return {
                                index: targetTree.indexOf(targetCommentNode),
                                insertAfter: true
                            }; /* Insert after comment */
                        } else {
                            return {
                                index: targetTree.indexOf(targetNextSetting),
                                insertAfter: false
                            }; /* Insert before target next setting */
                        }
                    } else {
                        const targetCommentNodes = findNodesBetween(
                            targetTree,
                            targetPreviousSetting,
                            targetTree[targetTree.length - 1]
                        );
                        const targetCommentNode = findLastMatchingTargetCommentNode(
                            sourceCommentNodes,
                            targetCommentNodes
                        );
                        if (targetCommentNode) {
                            return {
                                index: targetTree.indexOf(targetCommentNode),
                                insertAfter: true
                            }; /* Insert after comment */
                        } else {
                            return { index: targetTree.length - 1, insertAfter: true }; /* Insert at the end */
                        }
                    }
                }
            }
        }

        const sourceNextNode = sourceTree[sourceNodeIndex + 1];
        if (sourceNextNode) {
            /*
				Next node in source is a setting.
				Find the same setting in the target.
				Insert it before that setting
			*/
            if (sourceNextNode.setting) {
                const targetNextSetting = findSettingNode(sourceNextNode.setting.key, targetTree);
                if (targetNextSetting) {
                    /* Insert before target's next setting */
                    return { index: targetTree.indexOf(targetNextSetting), insertAfter: false };
                }
            }
            /* Next node in source is a comment */
            else {
                const sourceNextSettingNode = findNextSettingNode(sourceNodeIndex, sourceTree);
                /*
					Source has a setting defined after the setting to be added.
					Find the same next setting in the target.
					If found, insert after its previous setting so that comments are retrieved.
					Otherwise, insert at the beginning.
				*/
                if (sourceNextSettingNode) {
                    const targetNextSetting = findSettingNode(sourceNextSettingNode.setting!.key, targetTree);
                    if (targetNextSetting) {
                        const targetPreviousSetting = findPreviousSettingNode(
                            targetTree.indexOf(targetNextSetting),
                            targetTree
                        );
                        const sourceCommentNodes = findNodesBetween(
                            sourceTree,
                            sourceTree[sourceNodeIndex],
                            sourceNextSettingNode
                        );
                        if (targetPreviousSetting) {
                            const targetCommentNodes = findNodesBetween(
                                targetTree,
                                targetPreviousSetting,
                                targetNextSetting
                            );
                            const targetCommentNode = findLastMatchingTargetCommentNode(
                                sourceCommentNodes.reverse(),
                                targetCommentNodes.reverse()
                            );
                            if (targetCommentNode) {
                                return {
                                    index: targetTree.indexOf(targetCommentNode),
                                    insertAfter: false
                                }; /* Insert before comment */
                            } else {
                                return {
                                    index: targetTree.indexOf(targetPreviousSetting),
                                    insertAfter: true
                                }; /* Insert after target previous setting */
                            }
                        } else {
                            const targetCommentNodes = findNodesBetween(targetTree, targetTree[0], targetNextSetting);
                            const targetCommentNode = findLastMatchingTargetCommentNode(
                                sourceCommentNodes.reverse(),
                                targetCommentNodes.reverse()
                            );
                            if (targetCommentNode) {
                                return {
                                    index: targetTree.indexOf(targetCommentNode),
                                    insertAfter: false
                                }; /* Insert before comment */
                            } else {
                                return { index: 0, insertAfter: false }; /* Insert at the beginning */
                            }
                        }
                    }
                }
            }
        }
    }
    /* Insert at the end */
    return { index: targetTree.length - 1, insertAfter: true };
}

function insertAtLocation(
    content: string,
    key: string,
    value: unknown,
    location: InsertLocation,
    tree: INode[],
    formattingOptions: FormattingOptions
): string {
    let edits: Edit[];
    /* Insert at the end */
    if (location.index === -1) {
        edits = setProperty(content, [key], value, formattingOptions);
    } else {
        edits = getEditToInsertAtLocation(content, key, value, location, tree, formattingOptions).map(
            (edit) => withFormatting(content, edit, formattingOptions)[0]
        );
    }
    return applyEdits(content, edits);
}

function getEditToInsertAtLocation(
    content: string,
    key: string,
    value: unknown,
    location: InsertLocation,
    tree: INode[],
    formattingOptions: FormattingOptions
): Edit[] {
    const newProperty = `${JSON.stringify(key)}: ${JSON.stringify(value)}`;
    const eol = getEOL(formattingOptions, content);
    const node = tree[location.index];

    if (location.insertAfter) {
        const edits: Edit[] = [];

        /* Insert after a setting */
        if (node.setting) {
            edits.push({ offset: node.endOffset, length: 0, content: ',' + newProperty });
        }

        /* Insert after a comment */
        else {
            const nextSettingNode = findNextSettingNode(location.index, tree);
            const previousSettingNode = findPreviousSettingNode(location.index, tree);
            const previousSettingCommaOffset = previousSettingNode?.setting?.commaOffset;

            /* If there is a previous setting and it does not has comma then add it */
            if (previousSettingNode && previousSettingCommaOffset === undefined) {
                edits.push({ offset: previousSettingNode.endOffset, length: 0, content: ',' });
            }

            const isPreviouisSettingIncludesComment =
                previousSettingCommaOffset !== undefined && previousSettingCommaOffset > node.endOffset;
            edits.push({
                offset: isPreviouisSettingIncludesComment ? previousSettingCommaOffset + 1 : node.endOffset,
                length: 0,
                content: nextSettingNode ? eol + newProperty + ',' : eol + newProperty
            });
        }

        return edits;
    } else {
        /* Insert before a setting */
        if (node.setting) {
            return [{ offset: node.startOffset, length: 0, content: newProperty + ',' }];
        }

        /* Insert before a comment */
        const content =
            (tree[location.index - 1] && !tree[location.index - 1].setting /* previous node is comment */ ? eol : '') +
            newProperty +
            (findNextSettingNode(location.index, tree) ? ',' : '') +
            eol;
        return [{ offset: node.startOffset, length: 0, content }];
    }
}

function findSettingNode(key: string, tree: INode[]): INode | undefined {
    return tree.filter((node) => node.setting?.key === key)[0];
}

function findPreviousSettingNode(index: number, tree: INode[]): INode | undefined {
    for (let i = index - 1; i >= 0; i--) {
        if (tree[i].setting) {
            return tree[i];
        }
    }
    return undefined;
}

function findNextSettingNode(index: number, tree: INode[]): INode | undefined {
    for (let i = index + 1; i < tree.length; i++) {
        if (tree[i].setting) {
            return tree[i];
        }
    }
    return undefined;
}

function findNodesBetween(nodes: INode[], from: INode, till: INode): INode[] {
    const fromIndex = nodes.indexOf(from);
    const tillIndex = nodes.indexOf(till);
    return nodes.filter((node, index) => fromIndex < index && index < tillIndex);
}

function findLastMatchingTargetCommentNode(sourceComments: INode[], targetComments: INode[]): INode | undefined {
    if (sourceComments.length && targetComments.length) {
        let index = 0;
        for (; index < targetComments.length && index < sourceComments.length; index++) {
            if (sourceComments[index].value !== targetComments[index].value) {
                return targetComments[index - 1];
            }
        }
        return targetComments[index - 1];
    }
    return undefined;
}

interface INode {
    readonly startOffset: number;
    readonly endOffset: number;
    readonly value: string;
    readonly setting?: { readonly key: string; readonly commaOffset: number | undefined };
    readonly comment?: string;
}

function parseSettings(content: string): INode[] {
    const nodes: INode[] = [];
    let hierarchyLevel = -1;
    let startOffset: number;
    let key: string;

    const visitor: JSONVisitor = {
        onObjectBegin: (_offset: number) => {
            hierarchyLevel++;
        },
        onObjectProperty: (name: string, offset: number, _length: number) => {
            if (hierarchyLevel === 0) {
                // this is setting key
                startOffset = offset;
                key = name;
            }
        },
        onObjectEnd: (offset: number, length: number) => {
            hierarchyLevel--;
            if (hierarchyLevel === 0) {
                nodes.push({
                    startOffset,
                    endOffset: offset + length,
                    value: content.substring(startOffset, offset + length),
                    setting: { key, commaOffset: undefined }
                });
            }
        },
        onArrayBegin: (_offset: number, _length: number) => {
            hierarchyLevel++;
        },
        onArrayEnd: (offset: number, length: number) => {
            hierarchyLevel--;
            if (hierarchyLevel === 0) {
                nodes.push({
                    startOffset,
                    endOffset: offset + length,
                    value: content.substring(startOffset, offset + length),
                    setting: { key, commaOffset: undefined }
                });
            }
        },
        onLiteralValue: (value: unknown, offset: number, length: number) => {
            if (hierarchyLevel === 0) {
                nodes.push({
                    startOffset,
                    endOffset: offset + length,
                    value: content.substring(startOffset, offset + length),
                    setting: { key, commaOffset: undefined }
                });
            }
        },
        onSeparator: (sep: string, offset: number, _length: number) => {
            if (hierarchyLevel === 0) {
                if (sep === ',') {
                    let index = nodes.length - 1;
                    for (; index >= 0; index--) {
                        if (nodes[index].setting) {
                            break;
                        }
                    }
                    const node = nodes[index];
                    if (node) {
                        nodes.splice(index, 1, {
                            startOffset: node.startOffset,
                            endOffset: node.endOffset,
                            value: node.value,
                            setting: { key: node.setting!.key, commaOffset: offset }
                        });
                    }
                }
            }
        },
        onComment: (offset: number, length: number) => {
            if (hierarchyLevel === 0) {
                nodes.push({
                    startOffset: offset,
                    endOffset: offset + length,
                    value: content.substring(offset, offset + length)
                });
            }
        }
    };
    visit(content, visitor);
    return nodes;
}
