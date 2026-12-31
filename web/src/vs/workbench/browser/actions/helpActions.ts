/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyChord, KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { isLinux, isMacintosh, isWeb, language } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

class KeybindingsReferenceAction extends Action2 {
    static readonly ID = 'workbench.action.keybindingsReference';
    static readonly AVAILABLE = !!(isLinux
        ? product.keyboardShortcutsUrlLinux
        : isMacintosh
          ? product.keyboardShortcutsUrlMac
          : product.keyboardShortcutsUrlWin);

    constructor() {
        super({
            id: KeybindingsReferenceAction.ID,
            title: {
                ...localize2('keybindingsReference', 'Keyboard Shortcuts Reference'),
                mnemonicTitle: localize(
                    { key: 'miKeyboardShortcuts', comment: ['&& denotes a mnemonic'] },
                    '&&Keyboard Shortcuts Reference'
                )
            },
            category: Categories.Help,
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                when: null,
                primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyR)
            },
            menu: { id: MenuId.MenubarHelpMenu, group: '2_reference', order: 1 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        const url = isLinux
            ? productService.keyboardShortcutsUrlLinux
            : isMacintosh
              ? productService.keyboardShortcutsUrlMac
              : productService.keyboardShortcutsUrlWin;
        if (url) {
            openerService.open(URI.parse(url))?.catch(onUnexpectedError);
        }
    }
}

class OpenIntroductoryVideosUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openVideoTutorialsUrl';
    static readonly AVAILABLE = !!product.introductoryVideosUrl;

    constructor() {
        super({
            id: OpenIntroductoryVideosUrlAction.ID,
            title: {
                ...localize2('openVideoTutorialsUrl', 'Video Tutorials'),
                mnemonicTitle: localize(
                    { key: 'miVideoTutorials', comment: ['&& denotes a mnemonic'] },
                    '&&Video Tutorials'
                )
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '2_reference', order: 2 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        if (productService.introductoryVideosUrl) {
            openerService.open(URI.parse(productService.introductoryVideosUrl))?.catch(onUnexpectedError);
        }
    }
}

class OpenTipsAndTricksUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openTipsAndTricksUrl';
    static readonly AVAILABLE = !!product.tipsAndTricksUrl;

    constructor() {
        super({
            id: OpenTipsAndTricksUrlAction.ID,
            title: {
                ...localize2('openTipsAndTricksUrl', 'Tips and Tricks'),
                mnemonicTitle: localize(
                    { key: 'miTipsAndTricks', comment: ['&& denotes a mnemonic'] },
                    'Tips and Tri&&cks'
                )
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '2_reference', order: 3 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        if (productService.tipsAndTricksUrl) {
            openerService.open(URI.parse(productService.tipsAndTricksUrl))?.catch(onUnexpectedError);
        }
    }
}

class OpenDocumentationUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openDocumentationUrl';
    static readonly AVAILABLE = !!(isWeb ? product.serverDocumentationUrl : product.documentationUrl);

    constructor() {
        super({
            id: OpenDocumentationUrlAction.ID,
            title: {
                ...localize2('openDocumentationUrl', 'Documentation'),
                mnemonicTitle: localize(
                    { key: 'miDocumentation', comment: ['&& denotes a mnemonic'] },
                    '&&Documentation'
                )
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '1_welcome', order: 3 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);
        const url = isWeb ? productService.serverDocumentationUrl : productService.documentationUrl;

        if (url) {
            openerService.open(URI.parse(url))?.catch(onUnexpectedError);
        }
    }
}

class OpenNewsletterSignupUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openNewsletterSignupUrl';
    static readonly AVAILABLE = !!product.newsletterSignupUrl;

    constructor() {
        super({
            id: OpenNewsletterSignupUrlAction.ID,
            title: localize2('newsletterSignup', 'Signup for the VS Code Newsletter'),
            category: Categories.Help,
            f1: true
        });
    }

    run(accessor: ServicesAccessor) {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);
        const telemetryService = accessor.get(ITelemetryService);
        openerService
            .open(
                URI.parse(
                    `${productService.newsletterSignupUrl}?machineId=${encodeURIComponent(telemetryService.machineId)}`
                )
            )
            ?.catch(onUnexpectedError);
    }
}

class OpenYouTubeUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openYouTubeUrl';
    static readonly AVAILABLE = !!product.youTubeUrl;

    constructor() {
        super({
            id: OpenYouTubeUrlAction.ID,
            title: {
                ...localize2('openYouTubeUrl', 'Join Us on YouTube'),
                mnemonicTitle: localize(
                    { key: 'miYouTube', comment: ['&& denotes a mnemonic'] },
                    '&&Join Us on YouTube'
                )
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '3_feedback', order: 1 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        if (productService.youTubeUrl) {
            openerService.open(URI.parse(productService.youTubeUrl))?.catch(onUnexpectedError);
        }
    }
}

class OpenRequestFeatureUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openRequestFeatureUrl';
    static readonly AVAILABLE = !!product.requestFeatureUrl;

    constructor() {
        super({
            id: OpenRequestFeatureUrlAction.ID,
            title: {
                ...localize2('openUserVoiceUrl', 'Search Feature Requests'),
                mnemonicTitle: localize(
                    { key: 'miUserVoice', comment: ['&& denotes a mnemonic'] },
                    '&&Search Feature Requests'
                )
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '3_feedback', order: 2 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        if (productService.requestFeatureUrl) {
            openerService.open(URI.parse(productService.requestFeatureUrl))?.catch(onUnexpectedError);
        }
    }
}

class OpenLicenseUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openLicenseUrl';
    static readonly AVAILABLE = !!(isWeb ? product.serverLicense : product.licenseUrl);

    constructor() {
        super({
            id: OpenLicenseUrlAction.ID,
            title: {
                ...localize2('openLicenseUrl', 'View License'),
                mnemonicTitle: localize({ key: 'miLicense', comment: ['&& denotes a mnemonic'] }, 'View &&License')
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '4_legal', order: 1 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);
        const url = isWeb ? productService.serverLicenseUrl : productService.licenseUrl;

        if (url) {
            if (language) {
                const queryArgChar = url.indexOf('?') > 0 ? '&' : '?';
                openerService.open(URI.parse(`${url}${queryArgChar}lang=${language}`))?.catch(onUnexpectedError);
            } else {
                openerService.open(URI.parse(url))?.catch(onUnexpectedError);
            }
        }
    }
}

class OpenPrivacyStatementUrlAction extends Action2 {
    static readonly ID = 'workbench.action.openPrivacyStatementUrl';
    static readonly AVAILABLE = !!product.privacyStatementUrl;

    constructor() {
        super({
            id: OpenPrivacyStatementUrlAction.ID,
            title: {
                ...localize2('openPrivacyStatement', 'Privacy Statement'),
                mnemonicTitle: localize(
                    { key: 'miPrivacyStatement', comment: ['&& denotes a mnemonic'] },
                    'Privac&&y Statement'
                )
            },
            category: Categories.Help,
            f1: true,
            menu: { id: MenuId.MenubarHelpMenu, group: '4_legal', order: 2 }
        });
    }

    run(accessor: ServicesAccessor): void {
        const productService = accessor.get(IProductService);
        const openerService = accessor.get(IOpenerService);

        if (productService.privacyStatementUrl) {
            openerService.open(URI.parse(productService.privacyStatementUrl))?.catch(onUnexpectedError);
        }
    }
}

// --- Actions Registration

if (KeybindingsReferenceAction.AVAILABLE) {
    registerAction2(KeybindingsReferenceAction);
}

if (OpenIntroductoryVideosUrlAction.AVAILABLE) {
    registerAction2(OpenIntroductoryVideosUrlAction);
}

if (OpenTipsAndTricksUrlAction.AVAILABLE) {
    registerAction2(OpenTipsAndTricksUrlAction);
}

if (OpenDocumentationUrlAction.AVAILABLE) {
    registerAction2(OpenDocumentationUrlAction);
}

if (OpenNewsletterSignupUrlAction.AVAILABLE) {
    registerAction2(OpenNewsletterSignupUrlAction);
}

if (OpenYouTubeUrlAction.AVAILABLE) {
    registerAction2(OpenYouTubeUrlAction);
}

if (OpenRequestFeatureUrlAction.AVAILABLE) {
    registerAction2(OpenRequestFeatureUrlAction);
}

if (OpenLicenseUrlAction.AVAILABLE) {
    registerAction2(OpenLicenseUrlAction);
}

if (OpenPrivacyStatementUrlAction.AVAILABLE) {
    registerAction2(OpenPrivacyStatementUrlAction);
}
