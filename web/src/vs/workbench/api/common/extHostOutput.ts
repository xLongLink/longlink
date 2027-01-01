/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { toLocalISOString } from '@vswork/core/common/date.js';
import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { isString } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { ExtensionIdentifier, IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { FileSystemProviderErrorCode, toFileSystemProviderErrorCode } from '@vswork/platform/files/common/files.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    AbstractMessageLogger,
    ILogger,
    ILoggerService,
    ILogService,
    log,
    LogLevel
} from '@vswork/platform/log/common/log.js';
import type * as vscode from 'vscode';

import { OutputChannelUpdateMode } from '@/vs/workbench/services/output/common/output.js';
import { ExtHostOutputServiceShape, MainContext, MainThreadOutputServiceShape } from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostConsumerFileSystem } from '@/vs/workbench/api/common/extHostFileSystemConsumer.js';
import { IExtHostFileSystemInfo } from '@/vs/workbench/api/common/extHostFileSystemInfo.js';
import { IExtHostInitDataService } from '@/vs/workbench/api/common/extHostInitDataService.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';

class ExtHostOutputChannel extends AbstractMessageLogger implements vscode.LogOutputChannel {
    private offset: number = 0;

    public visible: boolean = false;

    constructor(
        readonly id: string,
        readonly name: string,
        protected readonly logger: ILogger,
        protected readonly proxy: MainThreadOutputServiceShape,
        readonly extension: IExtensionDescription
    ) {
        super();
        this.setLevel(logger.getLevel());
        this._register(logger.onDidChangeLogLevel((level) => this.setLevel(level)));
        this._register(toDisposable(handleAsync(() => this.proxy.$dispose(this.id))));
    }

    get logLevel(): LogLevel {
        return this.getLevel();
    }

    appendLine(value: string): void {
        this.append(value + '\n');
    }

    append(value: string): void {
        this.info(value);
    }

    clear(): void {
        const till = this.offset;
        Promise.resolve(this.logger.flush()).catch(onUnexpectedError);
        this.proxy.$update(this.id, OutputChannelUpdateMode.Clear, till)?.catch(onUnexpectedError);
    }

    replace(value: string): void {
        const till = this.offset;
        this.info(value);
        this.proxy.$update(this.id, OutputChannelUpdateMode.Replace, till)?.catch(onUnexpectedError);
        if (this.visible) {
            Promise.resolve(this.logger.flush()).catch(onUnexpectedError);
        }
    }

    show(columnOrPreserveFocus?: vscode.ViewColumn | boolean, preserveFocus?: boolean): void {
        Promise.resolve(this.logger.flush()).catch(onUnexpectedError);
        this.proxy
            .$reveal(this.id, !!(typeof columnOrPreserveFocus === 'boolean' ? columnOrPreserveFocus : preserveFocus))
            ?.catch(onUnexpectedError);
    }

    hide(): void {
        this.proxy.$close(this.id)?.catch(onUnexpectedError);
    }

    protected log(level: LogLevel, message: string): void {
        this.offset += VSBuffer.fromString(message).byteLength;
        log(this.logger, level, message);
        if (this.visible) {
            Promise.resolve(this.logger.flush()).catch(onUnexpectedError);
            this.proxy.$update(this.id, OutputChannelUpdateMode.Append)?.catch(onUnexpectedError);
        }
    }
}

class ExtHostLogOutputChannel extends ExtHostOutputChannel {
    override appendLine(value: string): void {
        this.append(value);
    }
}

export class ExtHostOutputService implements ExtHostOutputServiceShape {
    readonly _serviceBrand: undefined;

    private readonly proxy: MainThreadOutputServiceShape;

    private readonly outputsLocation: URI;
    private outputDirectoryPromise: PromiseLike<URI> | undefined;
    private readonly extensionLogDirectoryCreationPromise = new ResourceMap<PromiseLike<void>>();
    private readonly logOutputChannels = new ResourceMap<vscode.OutputChannel>();
    private namePool: number = 1;

    private readonly channels = new Map<string, ExtHostLogOutputChannel | ExtHostOutputChannel>();
    private visibleChannelId: string | null = null;

    constructor(
        @IExtHostRpcService extHostRpc: IExtHostRpcService,
        @IExtHostInitDataService private readonly initData: IExtHostInitDataService,
        @IExtHostConsumerFileSystem
        private readonly extHostFileSystem: IExtHostConsumerFileSystem,
        @IExtHostFileSystemInfo
        private readonly extHostFileSystemInfo: IExtHostFileSystemInfo,
        @ILoggerService private readonly loggerService: ILoggerService,
        @ILogService private readonly logService: ILogService
    ) {
        this.proxy = extHostRpc.getProxy(MainContext.MainThreadOutputService);
        this.outputsLocation = this.extHostFileSystemInfo.extUri.joinPath(
            initData.logsLocation,
            `output_logging_${toLocalISOString(new Date()).replace(/-|:|\.\d+Z$/g, '')}`
        );
    }

    $setVisibleChannel(visibleChannelId: string | null): void {
        this.visibleChannelId = visibleChannelId;
        for (const [id, channel] of this.channels) {
            channel.visible = id === this.visibleChannelId;
        }
    }

    createOutputChannel(
        name: string,
        options: string | { log: true } | undefined,
        extension: IExtensionDescription
    ): vscode.OutputChannel | vscode.LogOutputChannel {
        name = name.trim();
        if (!name) {
            throw new Error('illegal argument `name`. must not be falsy');
        }
        const log = typeof options === 'object' && options.log;
        const languageId = isString(options) ? options : undefined;
        if (isString(languageId) && !languageId.trim()) {
            throw new Error('illegal argument `languageId`. must not be empty');
        }

        const channelDisposables = new DisposableStore();
        let extHostOutputChannelPromise;
        let logLevel = this.initData.environment.extensionLogLevel?.find(([identifier]) =>
            ExtensionIdentifier.equals(extension.identifier, identifier)
        )?.[1];
        let logFile: URI | undefined;
        if (log) {
            const extensionLogDirectory = this.extHostFileSystemInfo.extUri.joinPath(
                this.initData.logsLocation,
                extension.identifier.value
            );
            logFile = this.extHostFileSystemInfo.extUri.joinPath(
                extensionLogDirectory,
                `${name.replace(/[\\/:*?"<>|]/g, '')}.log`
            );
            const existingOutputChannel = this.logOutputChannels.get(logFile);
            if (existingOutputChannel) {
                return existingOutputChannel;
            }
            // Only override the extension-specific default log level if the user has explicitly configured a level for this logger.
            // Note: registeredLogger.logLevel is undefined when using defaults, and a LogLevel value when explicitly set by the user.
            const registeredLogger = this.loggerService.getRegisteredLogger(logFile);
            if (registeredLogger?.logLevel !== undefined) {
                logLevel = registeredLogger.logLevel;
            }
            extHostOutputChannelPromise = this.doCreateLogOutputChannel(
                name,
                logFile,
                logLevel,
                extension,
                channelDisposables
            );
        } else {
            extHostOutputChannelPromise = this.doCreateOutputChannel(name, languageId, extension, channelDisposables);
        }

        extHostOutputChannelPromise
            .then((channel) => {
                this.channels.set(channel.id, channel);
                channel.visible = channel.id === this.visibleChannelId;
                channelDisposables.add(
                    toDisposable(() => {
                        this.channels.delete(channel.id);
                        if (logFile) {
                            this.logOutputChannels.delete(logFile);
                        }
                    })
                );
            })
            .catch(onUnexpectedError);

        if (logFile) {
            const logOutputChannel = this.createExtHostLogOutputChannel(
                name,
                logLevel ?? this.logService.getLevel(),
                extHostOutputChannelPromise,
                channelDisposables
            );
            this.logOutputChannels.set(logFile, logOutputChannel);
            return logOutputChannel;
        }
        return this.createExtHostOutputChannel(name, extHostOutputChannelPromise, channelDisposables);
    }

    private async doCreateOutputChannel(
        name: string,
        languageId: string | undefined,
        extension: IExtensionDescription,
        channelDisposables: DisposableStore
    ): Promise<ExtHostOutputChannel> {
        if (!this.outputDirectoryPromise) {
            this.outputDirectoryPromise = this.extHostFileSystem.value
                .createDirectory(this.outputsLocation)
                .then(() => this.outputsLocation);
        }
        const outputDir = await this.outputDirectoryPromise;
        const file = this.extHostFileSystemInfo.extUri.joinPath(
            outputDir,
            `${this.namePool++}-${name.replace(/[\\/:*?"<>|]/g, '')}.log`
        );
        const logger = channelDisposables.add(
            this.loggerService.createLogger(file, {
                logLevel: 'always',
                donotRotate: true,
                donotUseFormatters: true,
                hidden: true
            })
        );
        const id = await this.proxy.$register(name, file, languageId, extension.identifier.value);
        channelDisposables.add(toDisposable(() => this.loggerService.deregisterLogger(file)));
        return new ExtHostOutputChannel(id, name, logger, this.proxy, extension);
    }

    private async doCreateLogOutputChannel(
        name: string,
        file: URI,
        logLevel: LogLevel | undefined,
        extension: IExtensionDescription,
        channelDisposables: DisposableStore
    ): Promise<ExtHostLogOutputChannel> {
        await this.createExtensionLogDirectory(file);
        const id = `${extension.identifier.value}.${this.extHostFileSystemInfo.extUri.basename(file)}`;
        const logger = channelDisposables.add(
            this.loggerService.createLogger(file, { id, name, logLevel, extensionId: extension.identifier.value })
        );
        channelDisposables.add(toDisposable(() => this.loggerService.deregisterLogger(file)));
        return new ExtHostLogOutputChannel(id, name, logger, this.proxy, extension);
    }

    private createExtensionLogDirectory(file: URI): PromiseLike<void> {
        const extensionLogDirectory = this.extHostFileSystemInfo.extUri.dirname(file);
        let extensionLogDirectoryPromise = this.extensionLogDirectoryCreationPromise.get(extensionLogDirectory);
        if (!extensionLogDirectoryPromise) {
            this.extensionLogDirectoryCreationPromise.set(
                extensionLogDirectory,
                (extensionLogDirectoryPromise = (async () => {
                    try {
                        await this.extHostFileSystem.value.createDirectory(extensionLogDirectory);
                    } catch (err) {
                        if (toFileSystemProviderErrorCode(err) !== FileSystemProviderErrorCode.FileExists) {
                            throw err;
                        }
                    }
                })())
            );
        }
        return extensionLogDirectoryPromise;
    }

    private createExtHostOutputChannel(
        name: string,
        channelPromise: Promise<ExtHostOutputChannel>,
        channelDisposables: DisposableStore
    ): vscode.OutputChannel {
        const validate = () => {
            if (channelDisposables.isDisposed) {
                throw new Error('Channel has been closed');
            }
        };
        channelPromise.then((channel) => channelDisposables.add(channel)).catch(onUnexpectedError);
        return {
            get name(): string {
                return name;
            },
            append(value: string): void {
                validate();
                channelPromise.then((channel) => channel.append(value)).catch(onUnexpectedError);
            },
            appendLine(value: string): void {
                validate();
                channelPromise.then((channel) => channel.appendLine(value)).catch(onUnexpectedError);
            },
            clear(): void {
                validate();
                channelPromise.then((channel) => channel.clear()).catch(onUnexpectedError);
            },
            replace(value: string): void {
                validate();
                channelPromise.then((channel) => channel.replace(value)).catch(onUnexpectedError);
            },
            show(columnOrPreserveFocus?: vscode.ViewColumn | boolean, preserveFocus?: boolean): void {
                validate();
                channelPromise
                    .then((channel) => channel.show(columnOrPreserveFocus, preserveFocus))
                    .catch(onUnexpectedError);
            },
            hide(): void {
                validate();
                channelPromise.then((channel) => channel.hide()).catch(onUnexpectedError);
            },
            dispose(): void {
                channelDisposables.dispose();
            }
        };
    }

    private createExtHostLogOutputChannel(
        name: string,
        logLevel: LogLevel,
        channelPromise: Promise<ExtHostOutputChannel>,
        channelDisposables: DisposableStore
    ): vscode.LogOutputChannel {
        const validate = () => {
            if (channelDisposables.isDisposed) {
                throw new Error('Channel has been closed');
            }
        };
        const onDidChangeLogLevel = channelDisposables.add(new Emitter<LogLevel>());
        function setLogLevel(newLogLevel: LogLevel): void {
            logLevel = newLogLevel;
            onDidChangeLogLevel.fire(newLogLevel);
        }
        channelPromise
            .then((channel) => {
                if (channel.logLevel !== logLevel) {
                    setLogLevel(channel.logLevel);
                }
                channelDisposables.add(channel.onDidChangeLogLevel((e) => setLogLevel(e)));
            })
            .catch(onUnexpectedError);
        return {
            ...this.createExtHostOutputChannel(name, channelPromise, channelDisposables),
            get logLevel() {
                return logLevel;
            },
            onDidChangeLogLevel: onDidChangeLogLevel.event,
            trace(value: string, ...args: unknown[]): void {
                validate();
                channelPromise.then((channel) => channel.trace(value, ...args)).catch(onUnexpectedError);
            },
            debug(value: string, ...args: unknown[]): void {
                validate();
                channelPromise.then((channel) => channel.debug(value, ...args)).catch(onUnexpectedError);
            },
            info(value: string, ...args: unknown[]): void {
                validate();
                channelPromise.then((channel) => channel.info(value, ...args)).catch(onUnexpectedError);
            },
            warn(value: string, ...args: unknown[]): void {
                validate();
                channelPromise.then((channel) => channel.warn(value, ...args)).catch(onUnexpectedError);
            },
            error(value: Error | string, ...args: unknown[]): void {
                validate();
                channelPromise.then((channel) => channel.error(value, ...args)).catch(onUnexpectedError);
            }
        };
    }
}

export type IExtHostOutputService = ExtHostOutputService;
export const IExtHostOutputService = createDecorator<IExtHostOutputService>('IExtHostOutputService');
