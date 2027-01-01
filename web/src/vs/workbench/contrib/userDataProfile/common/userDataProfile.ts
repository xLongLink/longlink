/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { IUserDataProfile } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { IEditorPane } from '@/vs/workbench/common/editor.js';

export interface IUserDataProfilesEditor extends IEditorPane {
    createNewProfile(copyFrom?: URI | IUserDataProfile): Promise<void>;
    selectProfile(profile: IUserDataProfile): void;
}
