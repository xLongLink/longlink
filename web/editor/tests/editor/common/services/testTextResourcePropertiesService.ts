/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as platform from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';

import { ITextResourcePropertiesService } from '../../../../../src/vs/editor/common/services/textResourceConfiguration.js';

export class TestTextResourcePropertiesService implements ITextResourcePropertiesService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {}

    getEOL(resource: URI, language?: string): string {
        const eol = this.configurationService.getValue('files.eol', { overrideIdentifier: language, resource });
        if (eol && typeof eol === 'string' && eol !== 'auto') {
            return eol;
        }
        return platform.isLinux || platform.isMacintosh ? '\n' : '\r\n';
    }
}
