/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { Keybinding, KeyCodeChord, ResolvedKeybinding } from '@vswork/core/common/keybindings.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { OS } from '@vswork/core/common/platform.js';

import {
    ContextKeyExpression,
    ContextKeyValue,
    IContextKey,
    IContextKeyChangeEvent,
    IContextKeyService,
    IContextKeyServiceTarget,
    IScopedContextKeyService
} from '../../../../../src/vs/platform/contextkey/common/contextkey.js';
import { IKeybindingService, IKeyboardEvent } from '../../../../../src/vs/platform/keybinding/common/keybinding.js';
import { NoMatchingKb, ResolutionResult } from '../../../../../src/vs/platform/keybinding/common/keybindingResolver.js';
import { ResolvedKeybindingItem } from '../../../../../src/vs/platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '../../../../../src/vs/platform/keybinding/common/usLayoutResolvedKeybinding.js';

class MockKeybindingContextKey<T extends ContextKeyValue = ContextKeyValue> implements IContextKey<T> {
    private _defaultValue: T | undefined;
    private _value: T | undefined;

    constructor(defaultValue: T | undefined) {
        this._defaultValue = defaultValue;
        this._value = this._defaultValue;
    }

    public set(value: T | undefined): void {
        this._value = value;
    }

    public reset(): void {
        this._value = this._defaultValue;
    }

    public get(): T | undefined {
        return this._value;
    }
}

export class MockContextKeyService implements IContextKeyService {
    public _serviceBrand: undefined;
    private _keys = new Map<string, IContextKey>();

    public dispose(): void {
        //
    }
    public createKey<T extends ContextKeyValue = ContextKeyValue>(
        key: string,
        defaultValue: T | undefined
    ): IContextKey<T> {
        const ret = new MockKeybindingContextKey(defaultValue);
        this._keys.set(key, ret);
        return ret;
    }
    public contextMatchesRules(_rules: ContextKeyExpression): boolean {
        return false;
    }
    public get onDidChangeContext(): Event<IContextKeyChangeEvent> {
        return Event.None;
    }
    public bufferChangeEvents(callback: () => void) {
        callback();
    }
    public getContextKeyValue<T>(key: string): T | undefined;
    public getContextKeyValue(key: string): unknown {
        return this._keys.get(key)?.get();
    }
    public getContext(_domNode: HTMLElement) {
        return { getValue: <T extends ContextKeyValue>(key: string) => this.getContextKeyValue<T>(key) };
    }
    public createScoped(_domNode: HTMLElement): IScopedContextKeyService {
        return this;
    }
    public createOverlay(): IContextKeyService {
        return this;
    }
    updateParent(_parentContextKeyService: IContextKeyService): void {
        // no-op
    }
}

export class MockScopableContextKeyService extends MockContextKeyService {
    /**
     * Don't implement this for all tests since we rarely depend on this behavior and it isn't implemented fully
     */
    public override createScoped(_domNote: HTMLElement): IScopedContextKeyService {
        return new MockScopableContextKeyService();
    }
}

export class MockKeybindingService implements IKeybindingService {
    public _serviceBrand: undefined;

    public readonly inChordMode: boolean = false;

    public get onDidUpdateKeybindings(): Event<void> {
        return Event.None;
    }

    public getDefaultKeybindingsContent(): string {
        return '';
    }

    public getDefaultKeybindings(): ResolvedKeybindingItem[] {
        return [];
    }

    public getKeybindings(): ResolvedKeybindingItem[] {
        return [];
    }

    public resolveKeybinding(keybinding: Keybinding): ResolvedKeybinding[] {
        return USLayoutResolvedKeybinding.resolveKeybinding(keybinding, OS);
    }

    public resolveKeyboardEvent(keyboardEvent: IKeyboardEvent): ResolvedKeybinding {
        const chord = new KeyCodeChord(
            keyboardEvent.ctrlKey,
            keyboardEvent.shiftKey,
            keyboardEvent.altKey,
            keyboardEvent.metaKey,
            keyboardEvent.keyCode
        );
        return this.resolveKeybinding(chord.toKeybinding())[0];
    }

    public resolveUserBinding(_userBinding: string): ResolvedKeybinding[] {
        return [];
    }

    public lookupKeybindings(_commandId: string): ResolvedKeybinding[] {
        return [];
    }

    public lookupKeybinding(_commandId: string): ResolvedKeybinding | undefined {
        return undefined;
    }

    public customKeybindingsCount(): number {
        return 0;
    }

    public softDispatch(_keybinding: IKeyboardEvent, _target: IContextKeyServiceTarget): ResolutionResult {
        return NoMatchingKb;
    }

    public dispatchByUserSettingsLabel(_userSettingsLabel: string, _target: IContextKeyServiceTarget): void {}

    public dispatchEvent(_e: IKeyboardEvent, _target: IContextKeyServiceTarget): boolean {
        return false;
    }

    public enableKeybindingHoldMode(_commandId: string): undefined {
        return undefined;
    }

    public mightProducePrintableCharacter(_e: IKeyboardEvent): boolean {
        return false;
    }

    public toggleLogging(): boolean {
        return false;
    }

    public _dumpDebugInfo(): string {
        return '';
    }

    public _dumpDebugInfoJSON(): string {
        return '';
    }

    public registerSchemaContribution() {
        return Disposable.None;
    }

    public appendKeybinding(
        label: string,
        _commandId: string,
        _context?: IContextKeyService,
        _enforceContextCheck?: boolean
    ): string {
        return label;
    }
}
