/* SPDX-License-Identifier: MIT */

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { createScanner, getLocation, SyntaxKind } from '@vswork/core/common/jsonc-parser.js';
import { combinedDisposable } from '@vswork/core/common/lifecycle.js';
import { dirname, joinPath } from '@vswork/core/common/resources.js';
import { isRecord, isValidNPMName, registryPackage, stringField } from '@vswork/core/common/webLanguages.js';
import { localize } from '@vswork/core/nls.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { CompletionItemKind } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ConfigurationScope, Extensions, IConfigurationRegistry } from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

const sections = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'catalog']);
const setting = 'npm.fetchOnlinePackageInfo';

function dependency(model: ITextModel, cursor: Position) {
    const text = model.getValue();
    const offset = model.getOffsetAt(cursor);
    const { path, previousNode: node, isAtPropertyKey } = getLocation(text, offset);
    const [section, name] = path;
    if (path.length !== 2 || typeof section !== 'string' || !sections.has(section) || typeof name !== 'string') return;
    const start = node?.offset ?? offset;
    const end = start + (node?.length ?? 0);
    if (offset < start || offset > end || text.slice(start, end).includes('\n')) return;
    const scanner = createScanner(text, true);
    scanner.setPosition(end);
    const next = scanner.scan();
    return { name, isAtPropertyKey, next, range: Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end)) };
}

function lockedPackages(lock: unknown) {
    const packages = new Map<string, string>();
    if (!isRecord(lock)) return packages;
    const modern = isRecord(lock.packages);
    const entries = modern ? lock.packages : lock.dependencies;
    if (!isRecord(entries)) return packages;
    for (const [path, entry] of Object.entries(entries)) {
        if (modern && !path.startsWith('node_modules/')) continue;
        const name = modern ? path.slice('node_modules/'.length) : path;
        const version = stringField(entry, 'version');
        if (version && isValidNPMName(name)) packages.set(name, version);
    }
    return packages;
}

async function registry(path: string, token: CancellationToken): Promise<unknown> {
    if (token.isCancellationRequested) return;
    const controller = new AbortController();
    const subscription = token.onCancellationRequested(() => controller.abort());
    try {
        const response = await fetch(`https://registry.npmjs.org/${path}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
            credentials: 'omit', referrerPolicy: 'no-referrer'
        });
        if (response.ok) return await response.json();
    } catch {
        // Lockfile suggestions remain available when offline.
    } finally {
        subscription.dispose();
    }
    return undefined;
}

export function registerPackageJson(features: ILanguageFeaturesService, config: IConfigurationService, files: IFileService) {
    const selector = { language: 'json', pattern: '**/package.json' };
    const online = () => config.getValue<boolean>(setting) === true;
    const settings = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
    settings.registerConfiguration({
        id: 'npm', title: 'npm', properties: {
            [setting]: {
                type: 'boolean', default: false, scope: ConfigurationScope.APPLICATION,
                description: localize('npm.fetchOnlinePackageInfo', 'Send package names and search text to the public npm registry for suggestions and hover information.')
            }
        }
    });

    async function readLock(model: ITextModel, token: CancellationToken) {
        try {
            const resource = joinPath(dirname(model.uri), 'package-lock.json');
            const data = await files.readFile(resource, { limits: { size: 5 * 1024 * 1024 } }, token);
            return lockedPackages(JSON.parse(data.value.toString()));
        } catch {
            return new Map<string, string>();
        }
    }

    async function info(model: ITextModel, name: string, token: CancellationToken) {
        if (!isValidNPMName(name)) return;
        const [packages, result] = await Promise.all([
            readLock(model, token), online() ? registry(encodeURIComponent(name), token) : undefined
        ]);
        return { locked: packages.get(name), latest: registryPackage(result) };
    }

    return combinedDisposable(
        features.completionProvider.register(selector, {
            _debugDisplayName: 'npm', triggerCharacters: ['"', ':'],
            async provideCompletionItems(model, cursor, _context, token) {
                const target = dependency(model, cursor);
                if (!target) return;
                const { name, range, next } = target;
                if (!target.isAtPropertyKey) {
                    const data = await info(model, name, token);
                    const versions = new Set([data?.locked, data?.latest?.version]);
                    const suggestions = [...versions].flatMap(version => version ? ['', '^', '~'].map(prefix => {
                        const label = JSON.stringify(prefix + version);
                        return { label, range, insertText: label, kind: CompletionItemKind.Value };
                    }) : []);
                    return { suggestions };
                }
                const packages = await readLock(model, token);
                const search = online() && /^[\w@./-]{1,214}$/.test(name);
                if (search) {
                    const result = await registry(`-/v1/search?size=30&text=${encodeURIComponent(name)}`, token);
                    if (isRecord(result) && Array.isArray(result.objects)) {
                        for (const item of result.objects) {
                            if (!isRecord(item)) continue;
                            const key = stringField(item.package, 'name');
                            const version = stringField(item.package, 'version');
                            if (key && version && isValidNPMName(key) && !packages.has(key)) packages.set(key, version);
                        }
                    }
                }
                const suggestions = Array.from(packages, ([label, version]) => {
                    const key = JSON.stringify(label);
                    const comma = next === SyntaxKind.StringLiteral ? ',' : '';
                    const insertText = next === SyntaxKind.ColonToken ? key : `${key}: ${JSON.stringify(version)}${comma}`;
                    return { label, range, insertText, filterText: key, kind: CompletionItemKind.Property, detail: version };
                });
                return { suggestions, incomplete: online() };
            }
        }),
        features.hoverProvider.register(selector, {
            async provideHover(model, cursor, token) {
                const target = dependency(model, cursor);
                if (!target || target.range.isEmpty()) return;
                const data = await info(model, target.name, token);
                if (!data?.locked && !data?.latest) return;
                const content = new MarkdownString();
                if (data.latest) content.appendText(data.latest.description + '\n' + localize('npm.latest', 'Latest: {0}', data.latest.version));
                if (data.locked) content.appendText('\n' + localize('npm.locked', 'Locked: {0}', data.locked));
                return { range: target.range, contents: [content] };
            }
        })
    );
}
