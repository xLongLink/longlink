/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isNonEmptyArray } from '@vswork/core/common/arrays.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { isCancellationError, onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { revive } from '@vswork/core/common/marshalling.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import { cloneAndChange } from '@vswork/core/common/objects.js';
import { StopWatch } from '@vswork/core/common/stopwatch.js';
import { validateConstraint } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { IPosition, Position } from '@vswork/editor/common/core/position.js';
import { IRange, Range } from '@vswork/editor/common/core/range.js';
import { ISelection } from '@vswork/editor/common/core/selection.js';
import * as languages from '@vswork/editor/common/languages.js';
import { ICommandMetadata } from '@vswork/platform/commands/common/commands.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { TelemetryTrustedValue } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import type * as vscode from 'vscode';

import type { MarshalledCommentThread } from '@/vs/workbench/common/comments.js';
import { SerializableObjectWithBuffers } from '@/vs/workbench/services/extensions/common/proxyIdentifier.js';
import {
    ExtHostCommandsShape,
    ICommandDto,
    ICommandMetadataDto,
    MainContext,
    MainThreadCommandsShape,
    MainThreadTelemetryShape
} from '@/vs/workbench/api/common/extHost.protocol.js';
import { IExtHostRpcService } from '@/vs/workbench/api/common/extHostRpcService.js';
import { IExtHostTelemetry } from '@/vs/workbench/api/common/extHostTelemetry.js';
import { TestItemImpl } from '@/vs/workbench/api/common/extHostTestItem.js';
import * as extHostTypeConverter from '@/vs/workbench/api/common/extHostTypeConverters.js';
import * as extHostTypes from '@/vs/workbench/api/common/extHostTypes.js';

export function isMarshalledArgument<K extends keyof CommandArguments>(
    arg: unknown,
    id: K
): arg is CommandArguments[K] & { $mid: K } {
    return typeof arg === 'object' && arg !== null && '$mid' in arg && arg.$mid === id;
}
interface CommandArguments {
    [MarshalledId.CommentController]: { handle: number };
    [MarshalledId.CommentThread]: MarshalledCommentThread;
    [MarshalledId.CommentThreadReply]: { thread: MarshalledCommentThread; text: string };
    [MarshalledId.CommentThreadInstance]: { thread: MarshalledCommentThread };
    [MarshalledId.CommentNode]: { thread: MarshalledCommentThread; commentUniqueId: number };
    [MarshalledId.CommentThreadNode]: { thread: MarshalledCommentThread; commentUniqueId: number; text: string };
    [MarshalledId.ScmProvider]: { handle: number };
    [MarshalledId.ScmResourceGroup]: { sourceControlHandle: number; groupHandle: number };
    [MarshalledId.ScmResource]: { sourceControlHandle: number; groupHandle: number; handle: number };
    [MarshalledId.NotebookCellActionContext]: { notebookEditor: { notebookUri: URI }; cell: { handle: number } };
    [MarshalledId.NotebookActionContext]: { uri: URI };
    [MarshalledId.AgentSessionContext]: { session: { resource: URI } };
    [MarshalledId.TerminalContext]: { instanceId: number };
    [MarshalledId.TestItemContext]: import('@/vs/workbench/contrib/testing/common/testTypes.js').ITestItemContext;
    [MarshalledId.TestMessageMenuArgs]: import('@/vs/workbench/contrib/testing/common/testTypes.js').ITestMessageMenuArgs;
}
interface CommandHandler {
    callback(this: unknown, ...args: unknown[]): unknown;
    thisArg: unknown;
    metadata?: ICommandMetadata;
    extension?: IExtensionDescription;
}

export interface ArgumentProcessor {
    processArgument(arg: unknown, extension: IExtensionDescription | undefined): unknown;
}

export class ExtHostCommands implements ExtHostCommandsShape {
    readonly _serviceBrand: undefined;

    #proxy: MainThreadCommandsShape;

    private readonly _commands = new Map<string, CommandHandler>();
    private readonly _apiCommands = new Map<string, ApiCommand>();
    private readonly _executionParticipants = new Set<(command: string) => void>();
    #telemetry: MainThreadTelemetryShape;

    private readonly _logService: ILogService;
    readonly #extHostTelemetry: IExtHostTelemetry;
    private readonly _argumentProcessors: ArgumentProcessor[];

    readonly converter: CommandsConverter;

    constructor(
        @IExtHostRpcService extHostRpc: IExtHostRpcService,
        @ILogService logService: ILogService,
        @IExtHostTelemetry extHostTelemetry: IExtHostTelemetry
    ) {
        this.#proxy = extHostRpc.getProxy(MainContext.MainThreadCommands);
        this._logService = logService;
        this.#extHostTelemetry = extHostTelemetry;
        this.#telemetry = extHostRpc.getProxy(MainContext.MainThreadTelemetry);
        this.converter = new CommandsConverter(
            this,
            (id) => {
                // API commands that have no return type (void) can be
                // converted to their internal command and don't need
                // any indirection commands
                const candidate = this._apiCommands.get(id);
                return candidate?.result === ApiCommandResult.Void ? candidate : undefined;
            },
            logService
        );
        this._argumentProcessors = [
            {
                processArgument(a) {
                    // URI, Regex
                    return revive(a);
                }
            },
            {
                processArgument(arg) {
                    return cloneAndChange(arg, (obj) => {
                        // Reverse of https://github.com/microsoft/vscode/blob/1f28c5fc681f4c01226460b6d1c7e91b8acb4a5b/src/vs/workbench/api/node/extHostCommands.ts#L112-L127
                        if (Range.isIRange(obj)) {
                            return extHostTypeConverter.Range.to(obj);
                        }
                        if (Position.isIPosition(obj)) {
                            return extHostTypeConverter.Position.to(obj);
                        }
                        if (languages.isLocation(obj)) {
                            return extHostTypeConverter.location.to(obj);
                        }
                        if (obj instanceof VSBuffer) {
                            // Create a copy of the buffer since the original buffer is owned by the extension host and might be reused for other commands
                            return obj.buffer.buffer.slice(
                                obj.buffer.byteOffset,
                                obj.buffer.byteOffset + obj.buffer.byteLength
                            );
                        }
                        return Array.isArray(obj) ? undefined : obj;
                    });
                }
            }
        ];
    }

    registerArgumentProcessor(processor: ArgumentProcessor): void {
        this._argumentProcessors.push(processor);
    }

    /** Registers synchronous preparation to run before dispatching a command. */
    registerExecutionParticipant(participant: (command: string) => void): IDisposable {
        this._executionParticipants.add(participant);
        return toDisposable(() => this._executionParticipants.delete(participant));
    }

    registerApiCommand(apiCommand: ApiCommand): extHostTypes.Disposable {
        const registration = this.registerCommand(
            false,
            apiCommand.id,
            async (...apiArgs: unknown[]) => {
                const internalArgs = apiCommand.args.map((arg, i) => {
                    const value = apiArgs[i];
                    if (!arg.validate(value)) {
                        throw new Error(
                            `Invalid argument '${arg.name}' when running '${apiCommand.id}', received: ${typeof value === 'object' ? JSON.stringify(value, null, '\t') : String(apiArgs[i])} `
                        );
                    }
                    return arg.convert(apiArgs[i]);
                });

                const internalResult = await this.executeCommand(apiCommand.internalId, ...internalArgs);
                return apiCommand.result.convert(internalResult, apiArgs, this.converter);
            },
            undefined,
            { description: apiCommand.description, args: apiCommand.args, returns: apiCommand.result.description }
        );

        this._apiCommands.set(apiCommand.id, apiCommand);

        return new extHostTypes.Disposable(() => {
            registration.dispose();
            this._apiCommands.delete(apiCommand.id);
        });
    }

    registerCommand(
        global: boolean,
        id: string,
        callback: (...args: never[]) => unknown,
        thisArg?: unknown,
        metadata?: ICommandMetadata,
        extension?: IExtensionDescription
    ): extHostTypes.Disposable {
        this._logService.trace('ExtHostCommands#registerCommand', id);

        if (!id.trim().length) {
            throw new Error('invalid id');
        }

        if (this._commands.has(id)) {
            throw new Error(`command '${id}' already exists`);
        }

        this._commands.set(id, { callback, thisArg, metadata, extension });
        if (global) {
            Promise.resolve(this.#proxy.$registerCommand(id)).catch(onUnexpectedError);
        }

        return new extHostTypes.Disposable(() => {
            if (this._commands.delete(id)) {
                if (global) {
                    this.#proxy.$unregisterCommand(id);
                }
            }
        });
    }

    executeCommand<T>(id: string, ...args: unknown[]): Promise<T> {
        this._logService.trace('ExtHostCommands#executeCommand', id);
        return this._doExecuteCommand(id, args, true);
    }

    private async _doExecuteCommand<T>(id: string, args: unknown[], retry: boolean): Promise<T> {
        for (const participant of this._executionParticipants) {
            participant(id);
        }

        if (this._commands.has(id)) {
            // - We stay inside the extension host and support
            // 	 to pass any kind of parameters around.
            // - We still emit the corresponding activation event
            //   BUT we don't await that event
            Promise.resolve(this.#proxy.$fireCommandActivationEvent(id)).catch(onUnexpectedError);
            return this._executeContributedCommand<T>(id, args, false);
        } else {
            // automagically convert some argument types
            let hasBuffers = false;
            const toArgs = cloneAndChange(args, (value) => {
                if (value instanceof extHostTypes.Position) {
                    return extHostTypeConverter.Position.from(value);
                } else if (value instanceof extHostTypes.Range) {
                    return extHostTypeConverter.Range.from(value);
                } else if (value instanceof extHostTypes.Location) {
                    return extHostTypeConverter.location.from(value);
                } else if (extHostTypes.NotebookRange.isNotebookRange(value)) {
                    return extHostTypeConverter.NotebookRange.from(value);
                } else if (value instanceof ArrayBuffer) {
                    hasBuffers = true;
                    return VSBuffer.wrap(new Uint8Array(value));
                } else if (value instanceof Uint8Array) {
                    hasBuffers = true;
                    return VSBuffer.wrap(value);
                } else if (value instanceof VSBuffer) {
                    hasBuffers = true;
                    return value;
                }
                return Array.isArray(value) ? undefined : value;
            });

            try {
                const result = await this.#proxy.$executeCommand(
                    id,
                    hasBuffers ? new SerializableObjectWithBuffers(toArgs) : toArgs,
                    retry
                );
                return revive(result) as T;
            } catch (e) {
                // Rerun the command when it wasn't known, had arguments, and when retry
                // is enabled. We do this because the command might be registered inside
                // the extension host now and can therefore accept the arguments as-is.
                if (e instanceof Error && e.message === '$executeCommand:retry') {
                    return this._doExecuteCommand(id, args, false);
                } else {
                    throw e;
                }
            }
        }
    }

    private async _executeContributedCommand<T = unknown>(
        id: string,
        args: unknown[],
        annotateError: boolean
    ): Promise<T> {
        const command = this._commands.get(id);
        if (!command) {
            throw new Error('Unknown command');
        }
        const { thisArg, metadata } = command;
        if (metadata?.args) {
            for (let i = 0; i < metadata.args.length; i++) {
                try {
                    validateConstraint(args[i], metadata.args[i].constraint);
                } catch {
                    throw new Error(
                        `Running the contributed command: '${id}' failed. Illegal argument '${metadata.args[i].name}' - ${metadata.args[i].description}`
                    );
                }
            }
        }

        const stopWatch = StopWatch.create();
        try {
            return (await command.callback.apply(thisArg, args)) as T;
        } catch (err) {
            // The indirection-command from the converter can fail when invoking the actual
            // command and in that case it is better to blame the correct command
            if (id === this.converter.delegatingCommandId) {
                const actual = this.converter.getActualCommand(...args);
                if (actual) {
                    id = actual.command;
                }
            }
            if (!isCancellationError(err)) {
                this._logService.error(err instanceof Error ? err : String(err), id, command.extension?.identifier);
            }

            if (!annotateError) {
                throw err;
            }

            if (command.extension?.identifier) {
                const reported = this.#extHostTelemetry.onExtensionError(
                    command.extension.identifier,
                    err instanceof Error ? err : new Error(String(err))
                );
                this._logService.trace('forwarded error to extension?', reported, command.extension?.identifier);
            }

            throw new (class CommandError extends Error {
                readonly id = id;
                readonly source = command!.extension?.displayName ?? command!.extension?.name;
                constructor() {
                    super(toErrorMessage(err));
                }
            })();
        } finally {
            this._reportTelemetry(command, id, stopWatch.elapsed());
        }
    }

    private _reportTelemetry(command: CommandHandler, id: string, duration: number) {
        if (!command.extension) {
            return;
        }
        if (id.startsWith('code.copilot.logStructured')) {
            // This command is very active. See https://github.com/microsoft/vscode/issues/254153.
            return;
        }
        type ExtensionActionTelemetry = { extensionId: string; id: TelemetryTrustedValue<string>; duration: number };
        type ExtensionActionTelemetryMeta = {
            extensionId: {
                classification: 'SystemMetaData';
                purpose: 'FeatureInsight';
                comment: 'The id of the extension handling the command, informing which extensions provide most-used functionality.';
            };
            id: {
                classification: 'SystemMetaData';
                purpose: 'FeatureInsight';
                comment: 'The id of the command, to understand which specific extension features are most popular.';
            };
            duration: {
                classification: 'SystemMetaData';
                purpose: 'FeatureInsight';
                comment: 'The duration of the command execution, to detect performance issues';
            };
            owner: 'digitarald';
            comment: 'Used to gain insight on the most popular commands used from extensions';
        };
        this.#telemetry.$publicLog2<ExtensionActionTelemetry, ExtensionActionTelemetryMeta>(
            'Extension:ActionExecuted',
            { extensionId: command.extension.identifier.value, id: new TelemetryTrustedValue(id), duration: duration }
        );
    }

    $executeContributedCommand(id: string, ...args: unknown[]): Promise<unknown> {
        this._logService.trace('ExtHostCommands#$executeContributedCommand', id);

        const cmdHandler = this._commands.get(id);
        if (!cmdHandler) {
            return Promise.reject(new Error(`Contributed command '${id}' does not exist.`));
        } else {
            args = args.map((arg) =>
                this._argumentProcessors.reduce((r, p) => p.processArgument(r, cmdHandler.extension), arg)
            );
            return this._executeContributedCommand(id, args, true);
        }
    }

    getCommands(filterUnderscoreCommands: boolean = false): Promise<string[]> {
        this._logService.trace('ExtHostCommands#getCommands', filterUnderscoreCommands);

        return this.#proxy.$getCommands().then((result) => {
            if (filterUnderscoreCommands) {
                result = result.filter((command) => command[0] !== '_');
            }
            return result;
        });
    }

    $getContributedCommandMetadata(): Promise<{ [id: string]: string | ICommandMetadataDto }> {
        const result: { [id: string]: string | ICommandMetadata } = Object.create(null) as Record<
            string,
            string | ICommandMetadata
        >;
        for (const [id, command] of this._commands) {
            const { metadata } = command;
            if (metadata) {
                result[id] = metadata;
            }
        }
        return Promise.resolve(result);
    }
}

export type IExtHostCommands = ExtHostCommands;
export const IExtHostCommands = createDecorator<IExtHostCommands>('IExtHostCommands');

export class CommandsConverter implements extHostTypeConverter.ICommandsConverter {
    readonly delegatingCommandId: string = `__vsc${generateUuid()}`;
    private readonly _cache = new Map<string, vscode.Command>();
    private _cachIdPool = 0;

    // --- conversion between internal and api commands
    constructor(
        private readonly _commands: ExtHostCommands,
        private readonly _lookupApiCommand: (id: string) => ApiCommand | undefined,
        private readonly _logService: ILogService
    ) {
        this._commands.registerCommand(true, this.delegatingCommandId, this._executeConvertedCommand.bind(this), this);
    }

    toInternal(command: vscode.Command, disposables: DisposableStore): ICommandDto;
    toInternal(command: vscode.Command | undefined, disposables: DisposableStore): ICommandDto | undefined;
    toInternal(command: vscode.Command | undefined, disposables: DisposableStore): ICommandDto | undefined {
        if (!command) {
            return undefined;
        }

        const result: ICommandDto = {
            $ident: undefined,
            id: command.command,
            title: command.title,
            tooltip: command.tooltip
        };

        if (!command.command) {
            // falsy command id -> return converted command but don't attempt any
            // argument or API-command dance since this command won't run anyways
            return result;
        }

        const apiCommand = this._lookupApiCommand(command.command);
        if (apiCommand) {
            // API command with return-value can be converted inplace
            result.id = apiCommand.internalId;
            result.arguments = apiCommand.args.map((arg, i) => arg.convert(command.arguments && command.arguments[i]));
        } else if (isNonEmptyArray(command.arguments)) {
            // we have a contributed command with arguments. that
            // means we don't want to send the arguments around

            const id = `${command.command} /${++this._cachIdPool}`;
            this._cache.set(id, command);
            disposables.add(
                toDisposable(() => {
                    this._cache.delete(id);
                    this._logService.trace('CommandsConverter#DISPOSE', id);
                })
            );
            result.$ident = id;

            result.id = this.delegatingCommandId;
            result.arguments = [id];

            this._logService.trace('CommandsConverter#CREATE', command.command, id);
        }

        return result;
    }

    fromInternal(command: ICommandDto): vscode.Command | undefined {
        if (typeof command.$ident === 'string') {
            return this._cache.get(command.$ident);
        } else {
            return { command: command.id, title: command.title, arguments: command.arguments };
        }
    }

    getActualCommand(...args: unknown[]): vscode.Command | undefined {
        return this._cache.get(args[0] as string);
    }

    private _executeConvertedCommand<R>(...args: unknown[]): Promise<R> {
        const actualCmd = this.getActualCommand(...args);
        this._logService.trace('CommandsConverter#EXECUTE', args[0], actualCmd ? actualCmd.command : 'MISSING');

        if (!actualCmd) {
            return Promise.reject(new Error(`Actual command not found, wanted to execute ${String(args[0])}`));
        }
        return this._commands.executeCommand(actualCmd.command, ...((actualCmd.arguments || []) as unknown[]));
    }
}

export class ApiCommandArgument<V, O = V> {
    static readonly Uri = new ApiCommandArgument<URI>(
        'uri',
        'Uri of a text document',
        (v) => URI.isUri(v),
        (v) => v
    );
    static readonly Position = new ApiCommandArgument<extHostTypes.Position, IPosition>(
        'position',
        'A position in a text document',
        (v) => extHostTypes.Position.isPosition(v),
        extHostTypeConverter.Position.from
    );
    static readonly Range = new ApiCommandArgument<extHostTypes.Range, IRange>(
        'range',
        'A range in a text document',
        (v) => extHostTypes.Range.isRange(v),
        extHostTypeConverter.Range.from
    );
    static readonly Selection = new ApiCommandArgument<extHostTypes.Selection, ISelection>(
        'selection',
        'A selection in a text document',
        (v) => extHostTypes.Selection.isSelection(v),
        extHostTypeConverter.Selection.from
    );
    static readonly Number = new ApiCommandArgument<number>(
        'number',
        '',
        (v) => typeof v === 'number',
        (v) => v
    );
    static readonly String = new ApiCommandArgument<string>(
        'string',
        '',
        (v) => typeof v === 'string',
        (v) => v
    );

    static Arr<T, K = T>(element: ApiCommandArgument<T, K>) {
        return new ApiCommandArgument(
            `${element.name}_array`,
            `Array of ${element.name}, ${element.description}`,
            (v: unknown) => Array.isArray(v) && v.every(element.validate),
            (v: T[]) => v.map((e) => element.convert(e))
        );
    }

    static readonly CallHierarchyItem = new ApiCommandArgument(
        'item',
        'A call hierarchy item',
        (v) => v instanceof extHostTypes.CallHierarchyItem,
        extHostTypeConverter.CallHierarchyItem.from
    );
    static readonly TypeHierarchyItem = new ApiCommandArgument(
        'item',
        'A type hierarchy item',
        (v) => v instanceof extHostTypes.TypeHierarchyItem,
        extHostTypeConverter.TypeHierarchyItem.from
    );
    static readonly TestItem = new ApiCommandArgument(
        'testItem',
        'A VS Code TestItem',
        (v) => v instanceof TestItemImpl,
        extHostTypeConverter.TestItem.from
    );
    static readonly TestProfile = new ApiCommandArgument(
        'testProfile',
        'A VS Code test profile',
        (v) => v instanceof extHostTypes.TestRunProfileBase,
        extHostTypeConverter.TestRunProfile.from
    );

    constructor(
        readonly name: string,
        readonly description: string,
        readonly validate: (v: V) => boolean,
        readonly convert: (v: V) => O
    ) {}

    optional(): ApiCommandArgument<V | undefined | null, O | undefined | null> {
        return new ApiCommandArgument(
            this.name,
            `(optional) ${this.description}`,
            (value) => value === undefined || value === null || this.validate(value),
            (value) => (value === undefined ? undefined : value === null ? null : this.convert(value))
        );
    }

    with(name: string | undefined, description: string | undefined): ApiCommandArgument<V, O> {
        return new ApiCommandArgument(name ?? this.name, description ?? this.description, this.validate, this.convert);
    }
}

export class ApiCommandResult<V, O = V> {
    static readonly Void = new ApiCommandResult<void, void>('no result', (v) => v);

    constructor(
        readonly description: string,
        readonly convert: (v: V, apiArgs: unknown[], cmdConverter: CommandsConverter) => O
    ) {}
}

export class ApiCommand {
    constructor(
        readonly id: string,
        readonly internalId: string,
        readonly description: string,
        readonly args: {
            name: string;
            description: string;
            validate(value: unknown): boolean;
            convert(value: unknown): unknown;
        }[],
        readonly result: {
            description: string;
            convert(value: unknown, args: unknown[], converter: CommandsConverter): unknown;
        }
    ) {}
}
