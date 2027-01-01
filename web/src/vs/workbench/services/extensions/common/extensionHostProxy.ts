/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@/vs/base/common/buffer.js';
import { ExtensionIdentifier } from '@/vs/platform/extensions/common/extensions.js';

import { IExtensionDescriptionDelta } from '@/vs/workbench/services/extensions/common/extensionHostProtocol.js';
import { ActivationKind, ExtensionActivationReason } from '@/vs/workbench/services/extensions/common/extensions.js';

export interface IExtensionHostProxy {
    startExtensionHost(extensionsDelta: IExtensionDescriptionDelta): Promise<void>;
    extensionTestsExecute(): Promise<number>;
    activateByEvent(activationEvent: string, activationKind: ActivationKind): Promise<void>;
    activate(extensionId: ExtensionIdentifier, reason: ExtensionActivationReason): Promise<boolean>;
    deltaExtensions(extensionsDelta: IExtensionDescriptionDelta): Promise<void>;
    /**
     * Lets the tasks that hold an extension lock (`ExtensionContext.withLock`) finish. From now
     * on the extension host is granted no more locks. To be called before the extension host is
     * told to terminate, because from then on it can no longer reach this side, e.g. to store a
     * secret.
     */
    drainExtensionLocks(): Promise<void>;
    test_latency(n: number): Promise<number>;
    test_up(b: VSBuffer): Promise<number>;
    test_down(size: number): Promise<VSBuffer>;
}
