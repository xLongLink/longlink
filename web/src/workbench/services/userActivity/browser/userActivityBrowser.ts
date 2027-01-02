/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { userActivityRegistry } from '@/workbench/services/userActivity/common/userActivityRegistry.js';
import { DomActivityTracker } from '@/workbench/services/userActivity/browser/domActivityTracker.js';

userActivityRegistry.add(DomActivityTracker);
