/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapWebWorker } from '@vswork/core/common/worker/webWorkerBootstrap.js';

import { EditorWorker } from '@/vs/editor/common/services/editorWebWorker.js';

bootstrapWebWorker(() => new EditorWorker(null));
