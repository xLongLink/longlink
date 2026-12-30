/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as cp from 'child_process';
import { dirname } from 'path';

import { Location } from 'jsonc-parser';
import { XHRRequest } from 'request-light';
import { CompletionItem, CompletionItemKind, DocumentSelector, l10n, MarkdownString, Uri, workspace } from 'vscode';

import { fromNow } from './date';
import { IJSONContribution, ISuggestionsCollector } from './jsonContributions';
import { isRecord, isValidNPMName, parseNpmViewOutput, registryPackage, stringField, ViewPackageInfo } from './npmViewParser';

const LIMIT = 40;

const USER_AGENT = 'Visual Studio Code';

export class PackageJSONContribution implements IJSONContribution {
    private mostDependedOn = [
        'lodash',
        'async',
        'underscore',
        'request',
        'commander',
        'express',
        'debug',
        'chalk',
        'colors',
        'q',
        'coffee-script',
        'mkdirp',
        'optimist',
        'through2',
        'yeoman-generator',
        'moment',
        'bluebird',
        'glob',
        'gulp-util',
        'minimist',
        'cheerio',
        'pug',
        'redis',
        'node-uuid',
        'socket',
        'io',
        'uglify-js',
        'winston',
        'through',
        'fs-extra',
        'handlebars',
        'body-parser',
        'rimraf',
        'mime',
        'semver',
        'mongodb',
        'jquery',
        'grunt',
        'connect',
        'yosay',
        'underscore',
        'string',
        'xml2js',
        'ejs',
        'mongoose',
        'marked',
        'extend',
        'mocha',
        'superagent',
        'js-yaml',
        'xtend',
        'shelljs',
        'gulp',
        'yargs',
        'browserify',
        'minimatch',
        'react',
        'less',
        'prompt',
        'inquirer',
        'ws',
        'event-stream',
        'inherits',
        'mysql',
        'esprima',
        'jsdom',
        'stylus',
        'when',
        'readable-stream',
        'aws-sdk',
        'concat-stream',
        'chai',
        'Thenable',
        'wrench'
    ];

    private knownScopes = ['@types', '@angular', '@babel', '@nuxtjs', '@vue', '@bazel'];

    public getDocumentSelector(): DocumentSelector {
        return [{ language: 'json', scheme: '*', pattern: '**/package.json' }];
    }

    public constructor(
        private xhr: XHRRequest,
        private npmCommandPath: string | undefined
    ) {}

    private isEnabled() {
        return this.npmCommandPath || this.onlineEnabled();
    }

    private onlineEnabled() {
        return !!workspace.getConfiguration('npm').get('fetchOnlinePackageInfo');
    }

    public collectPropertySuggestions(
        _resource: Uri,
        location: Location,
        currentWord: string,
        addValue: boolean,
        isLast: boolean,
        collector: ISuggestionsCollector
    ): Thenable<void> | null {
        if (!this.isEnabled()) {
            return null;
        }

        if (
            location.matches(['dependencies']) ||
            location.matches(['devDependencies']) ||
            location.matches(['optionalDependencies']) ||
            location.matches(['peerDependencies']) ||
            location.matches(['catalog'])
        ) {
            if (currentWord.length > 0) {
                if (currentWord[0] === '@') {
                    if (currentWord.indexOf('/') !== -1) {
                        return this.collectScopedPackages(currentWord, addValue, isLast, collector);
                    }
                    for (const scope of this.knownScopes) {
                        const proposal = new CompletionItem(scope);
                        proposal.kind = CompletionItemKind.Property;
                        proposal.insertText = `"${scope}/`;
                        proposal.filterText = JSON.stringify(scope);
                        proposal.documentation = '';
                        proposal.command = { title: '', command: 'editor.action.triggerSuggest' };
                        collector.add(proposal);
                    }
                    collector.setAsIncomplete();
                }

                const queryUrl = `https://registry.npmjs.org/-/v1/search?size=${LIMIT}&text=${encodeURIComponent(currentWord)}`;
                return this.searchPackages(queryUrl, addValue, isLast, collector);
            } else {
                this.mostDependedOn.forEach((name) => {
                    let insertText = JSON.stringify(name);
                    if (addValue) {
                        insertText += ': ""';
                        if (!isLast) {
                            insertText += ',';
                        }
                    }
                    const proposal = new CompletionItem(name);
                    proposal.kind = CompletionItemKind.Property;
                    proposal.insertText = insertText;
                    proposal.filterText = JSON.stringify(name);
                    proposal.documentation = '';
                    collector.add(proposal);
                });

                collector.setAsIncomplete();
                return Promise.resolve();
            }
        }
        return null;
    }

    private collectScopedPackages(
        currentWord: string,
        addValue: boolean,
        isLast: boolean,
        collector: ISuggestionsCollector
    ): Thenable<void> {
        const segments = currentWord.split('/');
        if (segments.length === 2 && segments[0].length > 1) {
            const scope = segments[0].substr(1);
            let name = segments[1];
            if (name.length < 4) {
                name = '';
            }
            const queryUrl = `https://registry.npmjs.com/-/v1/search?text=scope:${scope}%20${name}&size=250`;
            return this.searchPackages(queryUrl, addValue, isLast, collector);
        }
        return Promise.resolve();
    }

    private async searchPackages(
        url: string,
        addValue: boolean,
        isLast: boolean,
        collector: ISuggestionsCollector
    ): Promise<void> {
        let response;
        try {
            response = await this.xhr({ url, headers: { agent: USER_AGENT } });
        } catch (error: unknown) {
            collector.error(
                l10n.t('Request to the NPM repository failed: {0}', stringField(error, 'responseText') ?? String(error))
            );
            return;
        }
        if (response.status !== 200) {
            collector.error(l10n.t('Request to the NPM repository failed: {0}', response.responseText));
            return;
        }
        collector.setAsIncomplete();
        let data: unknown;
        try {
            data = JSON.parse(response.responseText);
        } catch {
            return;
        }
        if (!isRecord(data) || !Array.isArray(data.objects)) return;
        const objects: unknown[] = data.objects;
        for (const item of objects) {
            if (isRecord(item) && isRecord(item.package))
                this.processPackage(item.package, addValue, isLast, collector);
        }
    }

    public async collectValueSuggestions(
        resource: Uri,
        location: Location,
        result: ISuggestionsCollector
    ): Promise<void> {
        if (!this.isEnabled()) {
            return;
        }

        if (
            location.matches(['dependencies', '*']) ||
            location.matches(['devDependencies', '*']) ||
            location.matches(['optionalDependencies', '*']) ||
            location.matches(['peerDependencies', '*']) ||
            location.matches(['catalog', '*'])
        ) {
            const currentKey = location.path[location.path.length - 1];
            if (typeof currentKey === 'string') {
                const info = await this.fetchPackageInfo(currentKey, resource);
                if (info && info.version) {
                    let name = JSON.stringify(info.version);
                    let proposal = new CompletionItem(name);
                    proposal.kind = CompletionItemKind.Property;
                    proposal.insertText = name;
                    proposal.documentation = l10n.t('The currently latest version of the package');
                    result.add(proposal);

                    name = JSON.stringify('^' + info.version);
                    proposal = new CompletionItem(name);
                    proposal.kind = CompletionItemKind.Property;
                    proposal.insertText = name;
                    proposal.documentation = l10n.t('Matches the most recent major version (1.x.x)');
                    result.add(proposal);

                    name = JSON.stringify('~' + info.version);
                    proposal = new CompletionItem(name);
                    proposal.kind = CompletionItemKind.Property;
                    proposal.insertText = name;
                    proposal.documentation = l10n.t('Matches the most recent minor version (1.2.x)');
                    result.add(proposal);
                }
            }
        }
    }

    private getDocumentation(
        description: string | undefined,
        version: string | undefined,
        time: string | undefined,
        homepage: string | undefined,
        installedVersion: string | undefined
    ): MarkdownString {
        const str = new MarkdownString();
        if (description) {
            str.appendText(description);
        }
        if (version) {
            str.appendText('\n\n');
            str.appendText(
                time
                    ? l10n.t('Latest version: {0} published {1}', version, fromNow(Date.parse(time), true, true))
                    : l10n.t('Latest version: {0}', version)
            );
        }
        if (installedVersion) {
            str.appendText('\n\n');
            str.appendText(l10n.t('Installed version: {0}', installedVersion));
        }
        if (homepage) {
            str.appendText('\n\n');
            str.appendText(homepage);
        }
        return str;
    }

    public resolveSuggestion(resource: Uri | undefined, item: CompletionItem): Thenable<CompletionItem | null> | null {
        if (item.kind === CompletionItemKind.Property && !item.documentation) {
            let name = item.label;
            if (typeof name !== 'string') {
                name = name.label;
            }

            return this.fetchPackageInfo(name, resource).then((info) => {
                if (info) {
                    item.documentation = this.getDocumentation(
                        info.description,
                        info.version,
                        info.time,
                        info.homepage,
                        info.installedVersion
                    );
                    return item;
                }
                return null;
            });
        }
        return null;
    }

    private async fetchPackageInfo(pack: string, resource: Uri | undefined): Promise<ViewPackageInfo | undefined> {
        if (!isValidNPMName(pack)) {
            return undefined; // avoid unnecessary lookups
        }
        let info: ViewPackageInfo | undefined;
        let installedVersion: string | undefined;
        if (this.npmCommandPath) {
            [info, installedVersion] = await Promise.all([
                this.npmView(this.npmCommandPath, pack, resource),
                this.npmListInstalledVersion(this.npmCommandPath, pack, resource)
            ]);
        }
        if (!info && this.onlineEnabled()) {
            info = await this.npmjsView(pack);
        }
        if (installedVersion) {
            info = info ?? { description: '' };
            info.installedVersion = installedVersion;
        }
        return info;
    }

    /**
     * Runs an npm command and returns its stdout, or undefined if the command fails.
     * Sets up cwd from resource, applies corepack env vars, and handles win32 shell quoting.
     * Pass ignoreError=true to return stdout even when the command exits with a non-zero code.
     */
    private async runNpmCommand(
        npmCommandPath: string,
        args: string[],
        resource: Uri | undefined
    ): Promise<string | undefined> {
        const cp = await import('child_process');
        return new Promise((resolve, _reject) => {
            const cwd = resource && resource.scheme === 'file' ? dirname(resource.fsPath) : undefined;

            // corepack npm wrapper would automatically update package.json. disable that behavior.
            // COREPACK_ENABLE_AUTO_PIN disables the package.json overwrite, and
            // COREPACK_ENABLE_PROJECT_SPEC makes the npm view command succeed
            //   even if packageManager specified a package manager other than npm.
            const env = { ...process.env, COREPACK_ENABLE_AUTO_PIN: '0', COREPACK_ENABLE_PROJECT_SPEC: '0' };
            let options: cp.ExecFileOptions = { cwd, env };
            let commandPath: string = npmCommandPath;
            if (process.platform === 'win32') {
                options = { cwd, env, shell: true };
                commandPath = `"${npmCommandPath}"`;
            }
            cp.execFile(commandPath, args, options, (error, stdout) => {
                resolve(error ? undefined : stdout.toString());
            });
        });
    }

    private async npmView(
        npmCommandPath: string,
        pack: string,
        resource: Uri | undefined
    ): Promise<ViewPackageInfo | undefined> {
        const args = ['view', '--json', '--', pack, 'description', 'dist-tags.latest', 'homepage', 'version', 'time'];
        const stdout = await this.runNpmCommand(npmCommandPath, args, resource);
        return stdout ? parseNpmViewOutput(stdout) : undefined;
    }

    private async npmjsView(pack: string): Promise<ViewPackageInfo | undefined> {
        const queryUrl = 'https://registry.npmjs.org/' + encodeURIComponent(pack);
        try {
            const success = await this.xhr({ url: queryUrl, headers: { agent: USER_AGENT } });
            const obj: unknown = JSON.parse(success.responseText);
            return registryPackage(obj);
        } catch {
            //ignore
        }
        return undefined;
    }

    private async npmListInstalledVersion(
        npmCommandPath: string,
        pack: string,
        resource: Uri | undefined
    ): Promise<string | undefined> {
        const args = ['ls', '--json', '--depth=0', '--', pack];
        const stdout = await this.runNpmCommand(npmCommandPath, args, resource);
        if (stdout) {
            try {
                const content: unknown = JSON.parse(stdout);
                if (isRecord(content) && isRecord(content.dependencies))
                    return stringField(content.dependencies[pack], 'version');
            } catch {
                // ignore
            }
        }
        return undefined;
    }

    public getInfoContribution(resource: Uri, location: Location): Thenable<MarkdownString[] | null> | null {
        if (!this.isEnabled()) {
            return null;
        }
        if (
            location.matches(['dependencies', '*']) ||
            location.matches(['devDependencies', '*']) ||
            location.matches(['optionalDependencies', '*']) ||
            location.matches(['peerDependencies', '*']) ||
            location.matches(['catalog', '*'])
        ) {
            const pack = location.path[location.path.length - 1];
            if (typeof pack === 'string') {
                return this.fetchPackageInfo(pack, resource).then((info) => {
                    if (info) {
                        return [
                            this.getDocumentation(
                                info.description,
                                info.version,
                                info.time,
                                info.homepage,
                                info.installedVersion
                            )
                        ];
                    }
                    return null;
                });
            }
        }
        return null;
    }

    private processPackage(
        pack: Record<string, unknown>,
        addValue: boolean,
        isLast: boolean,
        collector: ISuggestionsCollector
    ) {
        const name = stringField(pack, 'name');
        const version = stringField(pack, 'version');
        if (name) {
            let insertText = JSON.stringify(name);
            if (addValue) {
                insertText += ': ' + JSON.stringify(version ?? '');
                if (!isLast) {
                    insertText += ',';
                }
            }
            const proposal = new CompletionItem(name);
            proposal.kind = CompletionItemKind.Property;
            proposal.insertText = insertText;
            proposal.filterText = JSON.stringify(name);
            proposal.documentation = this.getDocumentation(
                stringField(pack, 'description'),
                version,
                undefined,
                stringField(pack.links, 'homepage'),
                undefined
            );
            collector.add(proposal);
        }
    }
}
