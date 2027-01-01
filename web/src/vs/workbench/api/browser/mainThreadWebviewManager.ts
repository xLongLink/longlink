/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { extHostCustomer, IExtHostContext } from '@/vs/workbench/services/extensions/common/extHostCustomers.js';
import * as extHostProtocol from '@/vs/workbench/api/common/extHost.protocol.js';
import { MainThreadCustomEditors } from '@/vs/workbench/api/browser/mainThreadCustomEditors.js';
import { MainThreadWebviewPanels } from '@/vs/workbench/api/browser/mainThreadWebviewPanels.js';
import { MainThreadWebviews } from '@/vs/workbench/api/browser/mainThreadWebviews.js';
import { MainThreadWebviewsViews } from '@/vs/workbench/api/browser/mainThreadWebviewViews.js';

@extHostCustomer
export class MainThreadWebviewManager extends Disposable {
    constructor(context: IExtHostContext, @IInstantiationService instantiationService: IInstantiationService) {
        super();

        const webviews = this._register(instantiationService.createInstance(MainThreadWebviews, context));
        context.set(extHostProtocol.MainContext.MainThreadWebviews, webviews);

        const webviewPanels = this._register(
            instantiationService.createInstance(MainThreadWebviewPanels, context, webviews)
        );
        context.set(extHostProtocol.MainContext.MainThreadWebviewPanels, webviewPanels);

        const customEditors = this._register(
            instantiationService.createInstance(MainThreadCustomEditors, context, webviews, webviewPanels)
        );
        context.set(extHostProtocol.MainContext.MainThreadCustomEditors, customEditors);

        const webviewViews = this._register(
            instantiationService.createInstance(MainThreadWebviewsViews, context, webviews)
        );
        context.set(extHostProtocol.MainContext.MainThreadWebviewViews, webviewViews);
    }
}
