/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { IDefaultAccount } from '@vswork/core/common/defaultAccount.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { SignOutOfAccountAction } from '../../../../../../src/vs/workbench/contrib/authentication/browser/actions/signOutOfAccountAction.js';
import { IAuthenticationAccessService } from '../../../../../../src/vs/workbench/services/authentication/browser/authenticationAccessService.js';
import { IAuthenticationUsageService } from '../../../../../../src/vs/workbench/services/authentication/browser/authenticationUsageService.js';
import { IAuthenticationService } from '../../../../../../src/vs/workbench/services/authentication/common/authentication.js';

suite('SignOutOfAccountAction', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    const defaultAccount: IDefaultAccount = {
        authenticationProvider: { id: 'microsoft', name: 'Microsoft', enterprise: false },
        accountName: 'alice',
        sessionId: 'microsoft-alice',
        enterprise: false
    };

    async function signOutOf(providerId: string, accountLabel: string): Promise<string[]> {
        const steps: string[] = [];
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(IAuthenticationService, {
            getSessions: (id: string) =>
                asPromise(() =>
                    ['alice', 'bob'].map((label) => ({
                        id: `${id}-${label}`,
                        accessToken: 'token',
                        account: { id: label, label },
                        scopes: []
                    }))
                ),
            removeSession: (id: string, sessionId: string) =>
                asPromise(() => {
                    steps.push(`remove ${id} ${sessionId}`);
                })
        });
        instantiationService.stub(IAuthenticationUsageService, {
            readAccountUsages: () => [],
            removeAccountUsage: (id: string, label: string) => {
                steps.push(`usage ${id} ${label}`);
            }
        });
        instantiationService.stub(IAuthenticationAccessService, {
            removeAllowedExtensions: (id: string, label: string) => {
                steps.push(`access ${id} ${label}`);
            }
        });
        instantiationService.stub(IDialogService, { confirm: () => Promise.resolve({ confirmed: true }) });
        instantiationService.stub(IDefaultAccountService, {
            currentDefaultAccount: defaultAccount,
            signOut: () =>
                asPromise(() => {
                    steps.push('default account signed out');
                })
        });
        await instantiationService.invokeFunction((accessor) =>
            new SignOutOfAccountAction().run(accessor, { providerId, accountLabel })
        );
        return steps;
    }

    test('the default account is signed out by the default account service, any other account by its own steps', async () => {
        assert.deepStrictEqual(
            {
                defaultAccount: await signOutOf('microsoft', 'alice'),
                sameNameOfAnotherProvider: await signOutOf('github', 'alice'),
                anotherAccount: await signOutOf('microsoft', 'bob')
            },
            {
                defaultAccount: ['default account signed out'],
                sameNameOfAnotherProvider: ['remove github github-alice', 'usage github alice', 'access github alice'],
                anotherAccount: ['remove microsoft microsoft-bob', 'usage microsoft bob', 'access microsoft bob']
            }
        );
    });
});
