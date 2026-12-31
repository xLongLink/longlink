/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Assert from '@vswork/core/common/assert.js';
import * as Types from '@vswork/core/common/types.js';

export interface IRegistry {
    /**
     * Adds the extension functions and properties defined by data to the
     * platform. The provided id must be unique.
     * @param id a unique identifier
     * @param data a contribution
     */
    add(id: string, data: object): void;

    /**
     * Returns true iff there is an extension with the provided id.
     * @param id an extension identifier
     */
    knows(id: string): boolean;

    /**
     * Returns the extension functions and properties defined by the specified key or null.
     * @param id an extension identifier
     */
    as<T>(id: string): T;
}

class RegistryImpl implements IRegistry {
    private readonly data = new Map<string, object>();

    public add(id: string, data: object): void {
        Assert.ok(Types.isString(id));
        Assert.ok(Types.isObject(data));
        Assert.ok(!this.data.has(id), 'There is already an extension with this id');

        this.data.set(id, data);
    }

    public knows(id: string): boolean {
        return this.data.has(id);
    }

    public as<T>(id: string): T;
    public as(id: string): object | null {
        return this.data.get(id) || null;
    }

    public dispose() {
        this.data.forEach((value) => {
            if ('dispose' in value && Types.isFunction(value.dispose)) {
                value.dispose();
            }
        });
        this.data.clear();
    }
}

export const Registry: IRegistry = new RegistryImpl();
