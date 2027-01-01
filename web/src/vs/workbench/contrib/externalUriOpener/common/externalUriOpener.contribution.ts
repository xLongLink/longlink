/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { externalUriOpenersConfigurationNode } from '@/vs/workbench/contrib/externalUriOpener/common/configuration.js';
import { ExternalUriOpenerService, IExternalUriOpenerService } from '@/vs/workbench/contrib/externalUriOpener/common/externalUriOpenerService.js';

registerSingleton(IExternalUriOpenerService, ExternalUriOpenerService, InstantiationType.Delayed);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration(
    externalUriOpenersConfigurationNode
);
