/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isValidBasename } from '@/vs/base/common/extpath.js';
import { IDisposable, toDisposable } from '@/vs/base/common/lifecycle.js';
import { Schemas } from '@/vs/base/common/network.js';
import { IPath, posix, win32 } from '@/vs/base/common/path.js';
import { OperatingSystem, OS } from '@/vs/base/common/platform.js';
import { basename } from '@/vs/base/common/resources.js';
import { URI } from '@/vs/base/common/uri.js';
import { IPathService, type IResourcePathProvider } from '@/vs/platform/path/common/pathService.js';
import { getVirtualWorkspaceScheme } from '@/vs/platform/workspace/common/virtualWorkspace.js';
import { IWorkspaceContextService } from '@/vs/platform/workspace/common/workspace.js';

import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';

export { IPathService } from '@/vs/platform/path/common/pathService.js';
export type { IResourcePathProvider } from '@/vs/platform/path/common/pathService.js';

export abstract class AbstractPathService implements IPathService {
    declare readonly _serviceBrand: undefined;

    private readonly pathProviders = new Map<string, IResourcePathProvider[]>();

    constructor(
        private localUserHome: URI,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IWorkspaceContextService private contextService: IWorkspaceContextService
    ) {}

    hasValidBasename(resource: URI, basename?: string): Promise<boolean>;
    hasValidBasename(resource: URI, os: OperatingSystem, basename?: string): boolean;
    hasValidBasename(resource: URI, arg2?: string | OperatingSystem, basename?: string): boolean | Promise<boolean> {
        // async version
        if (typeof arg2 === 'string' || typeof arg2 === 'undefined') {
            return Promise.resolve(this.doHasValidBasename(resource, OS, arg2));
        }

        // sync version
        return this.doHasValidBasename(resource, arg2, basename);
    }

    private doHasValidBasename(resource: URI, os: OperatingSystem, name?: string): boolean {
        // Our `isValidBasename` method only works with our
        // standard schemes for files on disk, either locally
        // or remote.
        if (resource.scheme === Schemas.file || resource.scheme === Schemas.vscodeRemote) {
            return isValidBasename(name ?? basename(resource), os === OperatingSystem.Windows);
        }

        return true;
    }

    get defaultUriScheme(): string {
        return AbstractPathService.findDefaultUriScheme(this.environmentService, this.contextService);
    }

    static findDefaultUriScheme(
        environmentService: IWorkbenchEnvironmentService,
        contextService: IWorkspaceContextService
    ): string {
        if (environmentService.remoteAuthority) {
            return Schemas.vscodeRemote;
        }

        const virtualWorkspace = getVirtualWorkspaceScheme(contextService.getWorkspace());
        if (virtualWorkspace) {
            return virtualWorkspace;
        }

        const firstFolder = contextService.getWorkspace().folders[0];
        if (firstFolder) {
            return firstFolder.uri.scheme;
        }

        const configuration = contextService.getWorkspace().configuration;
        if (configuration) {
            return configuration.scheme;
        }

        return Schemas.file;
    }

    userHome(options?: { preferLocal: boolean }): Promise<URI>;
    userHome(options: { preferLocal: true }): URI;
    userHome(options?: { preferLocal: boolean }): Promise<URI> | URI {
        return options?.preferLocal ? this.localUserHome : Promise.resolve(this.localUserHome);
    }

    get resolvedUserHome(): URI | undefined {
        return this.localUserHome;
    }

    get path(): Promise<IPath> {
        return Promise.resolve(this.pathForOperatingSystem(OS));
    }

    async getOperatingSystem(resource: URI): Promise<OperatingSystem | undefined> {
        if (resource.scheme === Schemas.file || resource.scheme === Schemas.vscodeRemote) {
            return OS;
        }
        return undefined;
    }

    async getPath(resource: URI): Promise<IPath | undefined> {
        const providers = this.pathProviders.get(resource.scheme.toLowerCase());
        if (providers) {
            for (let index = providers.length - 1; index >= 0; index--) {
                const path = await providers[index].getPath(resource);
                if (path !== undefined) {
                    return path;
                }
            }
        }

        const operatingSystem = await this.getOperatingSystem(resource);
        return operatingSystem === undefined ? undefined : this.pathForOperatingSystem(operatingSystem);
    }

    registerPathProvider(scheme: string, provider: IResourcePathProvider): IDisposable {
        const key = scheme.toLowerCase();
        const providers = this.pathProviders.get(key) ?? [];
        if (!this.pathProviders.has(key)) {
            this.pathProviders.set(key, providers);
        }
        providers.push(provider);

        return toDisposable(() => {
            const index = providers.indexOf(provider);
            if (index !== -1) {
                providers.splice(index, 1);
                if (providers.length === 0) {
                    this.pathProviders.delete(key);
                }
            }
        });
    }

    private pathForOperatingSystem(operatingSystem: OperatingSystem): IPath {
        return operatingSystem === OperatingSystem.Windows ? win32 : posix;
    }

    async fileURI(_path: string): Promise<URI> {
        let authority = '';

        // normalize to fwd-slashes on windows,
        // on other systems bwd-slashes are valid
        // filename character, eg /f\oo/ba\r.txt
        if (OS === OperatingSystem.Windows) {
            _path = _path.replace(/\\/g, '/');
        }

        // check for authority as used in UNC shares
        // or use the path as given
        if (_path[0] === '/' && _path[1] === '/') {
            const idx = _path.indexOf('/', 2);
            if (idx === -1) {
                authority = _path.substring(2);
                _path = '/';
            } else {
                authority = _path.substring(2, idx);
                _path = _path.substring(idx) || '/';
            }
        }

        return URI.from({ scheme: Schemas.file, authority, path: _path, query: '', fragment: '' });
    }
}
