/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { SeverityIcon } from '@vswork/core/browser/ui/severityIcon/severityIcon.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { parseLinkedText } from '@vswork/core/common/linkedText.js';
import { Schemas } from '@vswork/core/common/network.js';
import Severity from '@vswork/core/common/severity.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { Link } from '@vswork/platform/opener/browser/link.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import {
    TextSearchCompleteMessage,
    TextSearchCompleteMessageType
} from '../../../services/search/common/searchExtTypes.js';

export const renderSearchMessage = (
    message: TextSearchCompleteMessage,
    instantiationService: IInstantiationService,
    notificationService: INotificationService,
    openerService: IOpenerService,
    commandService: ICommandService,
    disposableStore: DisposableStore,
    triggerSearch: () => void
): HTMLElement => {
    const div = dom.$('div.providerMessage');
    const linkedText = parseLinkedText(message.text);
    dom.append(
        div,
        dom.$(
            '.' +
                SeverityIcon.className(
                    message.type === TextSearchCompleteMessageType.Information ? Severity.Info : Severity.Warning
                )
                    .split(' ')
                    .join('.')
        )
    );

    for (const node of linkedText.nodes) {
        if (typeof node === 'string') {
            dom.append(div, document.createTextNode(node));
        } else {
            const link = instantiationService.createInstance(Link, div, node, {
                opener: handleAsync(async (href: string) => {
                    if (!message.trusted) {
                        return;
                    }
                    const parsed = URI.parse(href, true);
                    if (parsed.scheme === Schemas.command && message.trusted) {
                        const result = await commandService.executeCommand<{ triggerSearch?: boolean }>(parsed.path);
                        if (result?.triggerSearch) {
                            triggerSearch();
                        }
                    } else if (parsed.scheme === Schemas.https) {
                        openerService.open(parsed)?.catch(onUnexpectedError);
                    } else {
                        if (parsed.scheme === Schemas.command && !message.trusted) {
                            notificationService.error(
                                nls.localize(
                                    'unable to open trust',
                                    'Unable to open command link from untrusted source: {0}',
                                    href
                                )
                            );
                        } else {
                            notificationService.error(
                                nls.localize('unable to open', 'Unable to open unknown link: {0}', href)
                            );
                        }
                    }
                })
            });
            disposableStore.add(link);
        }
    }
    return div;
};
