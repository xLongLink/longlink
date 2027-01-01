/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { assertFn } from '@/vs/base/common/assert.js';
export { type EqualityComparer, strictEquals } from '@/vs/base/common/equals.js';
export { BugIndicatingError, onBugIndicatingError, onUnexpectedError } from '@/vs/base/common/errors.js';
export { Event, type IValueWithChangeEvent } from '@/vs/base/common/event.js';
export { DisposableStore, type IDisposable, markAsDisposed, toDisposable, trackDisposable } from '@/vs/base/common/lifecycle.js';
