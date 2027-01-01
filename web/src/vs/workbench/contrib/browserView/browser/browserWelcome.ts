/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@/vs/workbench/contrib/browserView/browser/media/browserWelcome.css';
import { $ } from '@vswork/core/browser/dom.js';
import { renderIcon } from '@vswork/ui/base/iconLabel/iconLabels.js';
import { Codicon } from '@vswork/core/common/codicons.js';

/**
 * Creates the browser editor's welcome content.
 */
export function createBrowserWelcome(title: string, subtitle: string): HTMLElement {
    const container = $('.browser-welcome-container');
    const content = $('.browser-welcome-content');

    const iconContainer = $('.browser-welcome-icon');
    iconContainer.appendChild(renderIcon(Codicon.globe));
    content.appendChild(iconContainer);

    const titleElement = $('h2.browser-welcome-title');
    titleElement.textContent = title;
    content.appendChild(titleElement);

    const subtitleElement = $('.browser-welcome-subtitle');
    subtitleElement.textContent = subtitle;
    content.appendChild(subtitleElement);

    container.appendChild(content);
    return container;
}
