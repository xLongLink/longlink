/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSDataTransfer } from '@/base/common/dataTransfer.js';
import { InstantiationType, registerSingleton } from '@/platform/instantiation/common/extensions.js';
import { createDecorator } from '@/platform/instantiation/common/instantiation.js';

import { ITreeViewsDnDService as ITreeViewsDnDServiceCommon, TreeViewsDnDService } from '@/editor/common/services/treeViewsDnd.js';

export type ITreeViewsDnDService = ITreeViewsDnDServiceCommon<VSDataTransfer>;
export const ITreeViewsDnDService = createDecorator<ITreeViewsDnDService>('treeViewsDndService');
registerSingleton(ITreeViewsDnDService, TreeViewsDnDService, InstantiationType.Delayed);
