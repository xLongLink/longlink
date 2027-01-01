/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { OperatingSystem, OS } from '@/vs/base/common/platform.js';
import { URI } from '@/vs/base/common/uri.js';
import { ITextResourcePropertiesService } from '@/vs/editor/common/services/textResourceConfiguration.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@/vs/platform/instantiation/common/extensions.js';

export class TextResourcePropertiesService implements ITextResourcePropertiesService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
    ) {}

    getEOL(resource?: URI, language?: string): string {
        const eol = this.configurationService.getValue('files.eol', { overrideIdentifier: language, resource });
        if (eol && typeof eol === 'string' && eol !== 'auto') {
            return eol;
        }
        return OS === OperatingSystem.Windows ? '\r\n' : '\n';
    }
}

registerSingleton(ITextResourcePropertiesService, TextResourcePropertiesService, InstantiationType.Delayed);
