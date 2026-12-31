/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Action, IAction, Separator } from '@vswork/core/common/actions.js';
import { IDefaultAccount } from '@vswork/core/common/defaultAccount.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { AccountsActivityActionViewItem } from '../../../../../src/vs/workbench/browser/parts/globalCompositeBar.js';
import { ACCOUNTS_SHARED_SIGN_IN_GROUP } from '../../../../../src/vs/workbench/common/activity.js';
import {
    AuthenticationSession,
    AuthenticationSessionAccount
} from '../../../../../src/vs/workbench/services/authentication/common/authentication.js';

interface IUpdateAvatarTestHarness {
    avatarImg: HTMLImageElement;
    label: HTMLElement;
    configurationService: { getValue(): boolean };
    groupedAccounts: Map<string, (AuthenticationSessionAccount & { canSignOut: boolean })[]>;
    defaultAccountService: { currentDefaultAccount: IDefaultAccount | null };
    getDefaultAccountAvatarIcon(): URI | undefined;
}

interface IAddOrUpdateAccountTestHarness {
    groupedAccounts: Map<string, (AuthenticationSessionAccount & { canSignOut: boolean })[]>;
    sessionFromEmbedder: { value: Promise<undefined> };
    authenticationService: { getSessions(): Promise<readonly AuthenticationSession[]> };
}

const updateAvatar = Reflect.get(AccountsActivityActionViewItem.prototype, 'updateAvatar') as (
    this: IUpdateAvatarTestHarness
) => void;
const getDefaultAccountAvatarIcon = Reflect.get(
    AccountsActivityActionViewItem.prototype,
    'getDefaultAccountAvatarIcon'
) as (this: IUpdateAvatarTestHarness) => URI | undefined;
const addOrUpdateAccount = Reflect.get(AccountsActivityActionViewItem.prototype, 'addOrUpdateAccount') as (
    this: IAddOrUpdateAccountTestHarness,
    providerId: string,
    account: AuthenticationSessionAccount
) => Promise<void>;
const resolveMainMenuActions = Reflect.get(AccountsActivityActionViewItem.prototype, 'resolveMainMenuActions') as (
    this: object,
    menu: object,
    settings: object,
    disposables: DisposableStore
) => Promise<IAction[]>;

function createDefaultAccount(providerId: string, accountName: string): IDefaultAccount {
    return {
        authenticationProvider: { id: providerId, name: providerId, enterprise: false },
        accountName,
        sessionId: 'test-session',
        enterprise: false
    };
}

function createHarness(
    groupedAccounts: Map<string, (AuthenticationSessionAccount & { canSignOut: boolean })[]>,
    currentDefaultAccount: IDefaultAccount | null
): IUpdateAvatarTestHarness {
    return {
        avatarImg: document.createElement('img'),
        label: document.createElement('div'),
        configurationService: { getValue: () => true },
        groupedAccounts,
        defaultAccountService: { currentDefaultAccount },
        getDefaultAccountAvatarIcon
    };
}

suite('AccountsActivityActionViewItem - updateAvatar', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    const firstIcon = URI.parse('https://example.com/first.png');
    const defaultIcon = URI.parse('https://example.com/default.png');

    function createGroupedAccounts(): Map<string, (AuthenticationSessionAccount & { canSignOut: boolean })[]> {
        const groupedAccounts = new Map<string, (AuthenticationSessionAccount & { canSignOut: boolean })[]>();
        groupedAccounts.set('github', [{ id: 'first-id', label: 'first-account', icon: firstIcon, canSignOut: true }]);
        groupedAccounts.set('microsoft', [
            { id: 'default-id', label: 'default-account', icon: defaultIcon, canSignOut: true }
        ]);
        return groupedAccounts;
    }

    test('prefers the current default account avatar over the first account with an icon', () => {
        const harness = createHarness(createGroupedAccounts(), createDefaultAccount('microsoft', 'default-account'));

        updateAvatar.call(harness);

        assert.deepStrictEqual(
            { src: harness.avatarImg.src, hasAvatarClass: harness.label.classList.contains('has-avatar') },
            { src: defaultIcon.toString(true), hasAvatarClass: true }
        );
    });

    test('falls back to the first account with an icon when there is no default account', () => {
        const harness = createHarness(createGroupedAccounts(), null);

        updateAvatar.call(harness);

        assert.deepStrictEqual(
            { src: harness.avatarImg.src, hasAvatarClass: harness.label.classList.contains('has-avatar') },
            { src: firstIcon.toString(true), hasAvatarClass: true }
        );
    });

    test('falls back to the first account with an icon when the matching default account has no icon', () => {
        const groupedAccounts = createGroupedAccounts();
        groupedAccounts.set('microsoft', [
            { id: 'default-id', label: 'default-account', icon: undefined, canSignOut: true }
        ]);
        const harness = createHarness(groupedAccounts, createDefaultAccount('microsoft', 'default-account'));

        updateAvatar.call(harness);

        assert.deepStrictEqual(
            { src: harness.avatarImg.src, hasAvatarClass: harness.label.classList.contains('has-avatar') },
            { src: firstIcon.toString(true), hasAvatarClass: true }
        );
    });
});

suite('AccountsActivityActionViewItem - addOrUpdateAccount', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    function createAddOrUpdateHarness(
        accounts: (AuthenticationSessionAccount & { canSignOut: boolean })[]
    ): IAddOrUpdateAccountTestHarness {
        return {
            groupedAccounts: new Map([['github', accounts]]),
            sessionFromEmbedder: { value: Promise.resolve(undefined) },
            authenticationService: { getSessions: () => Promise.resolve([]) }
        };
    }

    test('updates the icon of an existing account, including clearing a stale one', async () => {
        const harness = createAddOrUpdateHarness([
            { id: 'account-id', label: 'account', icon: URI.parse('https://example.com/stale.png'), canSignOut: true }
        ]);

        await addOrUpdateAccount.call(harness, 'github', {
            id: 'account-id',
            label: 'account',
            icon: URI.parse('https://example.com/fresh.png')
        });
        const updated = harness.groupedAccounts.get('github')?.[0].icon;

        await addOrUpdateAccount.call(harness, 'github', { id: 'account-id', label: 'account' });
        const cleared = harness.groupedAccounts.get('github')?.[0].icon;

        assert.deepStrictEqual([updated, cleared], [URI.parse('https://example.com/fresh.png'), undefined]);
    });
});

suite('AccountsActivityActionViewItem - account tiers', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createHarness(initialized: boolean) {
        return {
            initialized,
            authenticationService: { getProviderIds: () => [], isDynamicAuthenticationProvider: () => false },
            groupedAccounts: new Map(),
            problematicProviders: new Set(),
            configurationService: { getValue: (key: string) => key !== 'chat.disableAIFeatures' },
            addAccountsFromProvider: async () => {}
        };
    }

    test('keeps settings available below account commands while shared accounts resolve', async () => {
        const actionDisposables = disposables.add(new DisposableStore());
        const github = disposables.add(new Action('github', 'Sign in with GitHub'));
        const manage = disposables.add(new Action('manage', 'Manage Language Model Access'));
        const menu = {
            getActions: () => [
                [ACCOUNTS_SHARED_SIGN_IN_GROUP, [github]],
                ['z_manage', [manage]]
            ]
        };
        const settings = disposables.add(new Action('settings', 'Settings'));
        const actions = await resolveMainMenuActions.call(
            createHarness(false),
            menu,
            { getActions: () => [['configuration', [settings]]] },
            actionDisposables
        );

        assert.deepStrictEqual(
            actions.map((action) => (action instanceof Separator ? 'separator' : action.label)),
            [
                'Loading...',
                'separator',
                'Sign in with GitHub',
                'separator',
                'Manage Language Model Access',
                'separator',
                'Settings'
            ]
        );
    });

    test('places shared sign-in before unrelated account commands', async () => {
        const actionDisposables = disposables.add(new DisposableStore());
        const github = disposables.add(new Action('github', 'Sign in with GitHub'));
        const manage = disposables.add(new Action('manage', 'Manage Language Model Access'));
        const menu = {
            getActions: () => [
                [ACCOUNTS_SHARED_SIGN_IN_GROUP, [github]],
                ['z_manage', [manage]]
            ]
        };
        const actions = await resolveMainMenuActions.call(
            createHarness(true),
            menu,
            { getActions: () => [] },
            actionDisposables
        );

        assert.deepStrictEqual(
            actions.map((action) => (action instanceof Separator ? 'separator' : action.label)),
            ['Sign in with GitHub', 'separator', 'Manage Language Model Access']
        );
    });
});
