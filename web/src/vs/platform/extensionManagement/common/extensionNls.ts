/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage } from '@vswork/core/common/errors.js';
import { isString } from '@vswork/core/common/types.js';
import { localize } from '@vswork/core/nls.js';

import { ILocalizedString } from '@/vs/platform/action/common/action.js';
import { IExtensionManifest } from '@/vs/platform/extensions/common/extensions.js';
import { ILogger } from '@/vs/platform/log/common/log.js';
import { isRecord } from '@/vs/platform/extensionManagement/common/extensionManagementUtil.js';

export interface ITranslations {
    [key: string]: string | { message: string; comment: string[] } | undefined;
}

function getMessage(value: unknown): string | undefined {
    if (isString(value)) {
        return value;
    }
    return isRecord(value) && isString(value.message) ? value.message : undefined;
}

export function localizeManifest(
    logger: ILogger,
    extensionManifest: IExtensionManifest,
    translations: Record<string, unknown>,
    fallbackTranslations?: Record<string, unknown>
): IExtensionManifest {
    try {
        replaceNLStrings(logger, extensionManifest, translations, fallbackTranslations);
    } catch (error) {
        logger.error(getErrorMessage(error));
        /*Ignore Error*/
    }
    return extensionManifest;
}

/**
 * This routine makes the following assumptions:
 * The root element is an object literal
 */
function replaceNLStrings(
    logger: ILogger,
    extensionManifest: IExtensionManifest,
    messages: Record<string, unknown>,
    originalMessages?: Record<string, unknown>
): void {
    const processEntry = <K extends string | number>(obj: Record<K, unknown>, key: K, command?: boolean) => {
        const value = obj[key];
        if (isString(value)) {
            const str = value;
            const length = str.length;
            if (length > 1 && str[0] === '%' && str[length - 1] === '%') {
                const messageKey = str.substr(1, length - 2);
                let translated = messages[messageKey];
                // If the messages come from a language pack they might miss some keys
                // Fill them from the original messages.
                if (translated === undefined && originalMessages) {
                    translated = originalMessages[messageKey];
                }
                const message = getMessage(translated);

                // This branch returns ILocalizedString's instead of Strings so that the Command Palette can contain both the localized and the original value.
                const originalMessage = getMessage(originalMessages?.[messageKey]);

                if (!message) {
                    if (!originalMessage) {
                        logger.warn(
                            `[${extensionManifest.name}]: ${localize('missingNLSKey', "Couldn't find message for key {0}.", messageKey)}`
                        );
                    }
                    return;
                }

                if (
                    // if we are translating the title or category of a command
                    command &&
                    (key === 'title' || key === 'category') &&
                    // and the original value is not the same as the translated value
                    originalMessage &&
                    originalMessage !== message
                ) {
                    const localizedString: ILocalizedString = { value: message, original: originalMessage };
                    obj[key] = localizedString;
                } else {
                    obj[key] = message;
                }
            }
        } else if (isRecord(value)) {
            for (const k of Object.keys(value)) {
                processEntry(value, k, command || k === 'commands');
            }
        } else if (Array.isArray(value)) {
            for (let i = 0; i < value.length; i++) {
                processEntry(value, i, command);
            }
        }
    };

    for (const key of Object.keys(extensionManifest)) {
        processEntry(extensionManifest, key);
    }
}
