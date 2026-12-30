/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IHoverDelegate } from '@vswork/core/browser/ui/hover/hoverDelegate.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IResolvedFolderLocation } from '@vswork/platform/workspace/common/folderLocations.js';

import { CommandCenterLabel } from '../../../../../src/vs/workbench/browser/parts/titlebar/commandCenterLabel.js';

suite('CommandCenterLabel', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    const hoverDelegate = {} as IHoverDelegate;

    function createLocation(description?: string, icon = Codicon.gitBranch): IResolvedFolderLocation {
        return {
            uri: URI.file('/work/repo.worktrees/feature'),
            label: 'feature',
            description,
            icon,
            providerId: 'test',
            builtIn: true
        };
    }

    function createLabel(
        hovers: string[] = [],
        hoverContents?: Map<HTMLElement, () => string | HTMLElement | undefined>
    ) {
        const element = document.createElement('div');
        const hoverService = new (class extends mock<IHoverService>() {
            override setupManagedHover(
                _delegate: IHoverDelegate,
                target: HTMLElement,
                content: string | HTMLElement | (() => string | HTMLElement | undefined)
            ) {
                hovers.push(typeof content === 'object' ? Object.prototype.toString.call(content) : String(content));
                hoverContents?.set(target, typeof content === 'function' ? content : () => content);
                return toDisposable(() => hovers.push('disposed')) as ReturnType<IHoverService['setupManagedHover']>;
            }
        })();
        return { element, label: disposables.add(new CommandCenterLabel(element, hoverDelegate, hoverService)) };
    }

    test('renders the name, then the location icon and label, read once and described by the hover with the description', () => {
        const hovers: string[] = [];
        const { element, label } = createLabel(hovers);

        label.update('repo', createLocation('feature-branch'));
        const withDescription = {
            hasLocation: element.classList.contains('has-folder-location'),
            aria: element.getAttribute('aria-label'),
            text: element.textContent,
            nameHasIcon: !!element.querySelector('.folder-location-name .codicon'),
            groupIcon: !!element.querySelector('.folder-location-group > .folder-location-icon.codicon-git-branch')
        };
        label.update('repo', createLocation());
        label.dispose();

        assert.deepStrictEqual(
            [withDescription, element.getAttribute('aria-label'), hovers],
            [
                {
                    hasLocation: true,
                    aria: 'repo, Folder Location, feature',
                    text: 'repo·feature',
                    nameHasIcon: false,
                    groupIcon: true
                },
                'repo, Folder Location, feature',
                [
                    `feature (alternate location of 'repo')\nfeature-branch`,
                    'disposed',
                    `feature (alternate location of 'repo')`,
                    'disposed'
                ]
            ]
        );
    });

    test('renders the location own icon', () => {
        const { element, label } = createLabel();
        label.update('repo', { ...createLocation(), icon: Codicon.worktree });

        assert.deepStrictEqual(
            [...element.querySelectorAll('.codicon')].map((icon) => icon.classList.contains('codicon-worktree')),
            [true]
        );
    });

    test('resets to plain text at the primary location', () => {
        const { element, label } = createLabel();
        label.update('repo', createLocation('feature-branch'));

        label.update('repo', undefined);

        assert.deepStrictEqual(
            {
                hasLocation: element.classList.contains('has-folder-location'),
                aria: element.getAttribute('aria-label'),
                html: element.innerHTML
            },
            { hasLocation: false, aria: null, html: 'repo' }
        );
    });
});
