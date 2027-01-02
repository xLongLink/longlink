/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { assertFn } from '@/base/common/assert.js';
export { type EqualityComparer, strictEquals } from '@/base/common/equals.js';
export { BugIndicatingError, onBugIndicatingError, onUnexpectedError } from '@/base/common/errors.js';
export { Event, type IValueWithChangeEvent } from '@/base/common/event.js';
export { DisposableStore, type IDisposable, markAsDisposed, toDisposable, trackDisposable } from '@/base/common/lifecycle.js';
