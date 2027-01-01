/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Greenfield virtual scheduling primitives.
//
// This folder is the new home for virtual-time scheduling. It supersedes
// `timeTravelScheduler.ts`, which is retained as a @deprecated re-export shim.

export type { TimeApi } from '@web/editor/tests/core/common/virtualScheduling/timeApi.js';
export { captureGlobalTimeApi, realTimeApi } from '@web/editor/tests/core/common/virtualScheduling/timeApi.js';

export type { EventSource, VirtualEvent, VirtualTime } from '@web/editor/tests/core/common/virtualScheduling/virtualClock.js';
export { VirtualClock } from '@web/editor/tests/core/common/virtualScheduling/virtualClock.js';

export type { RunAsHandlerOptions } from '@web/editor/tests/core/common/virtualScheduling/trace.js';
export { ROOT_TRACE, Trace, TraceContext, createTraceRoot } from '@web/editor/tests/core/common/virtualScheduling/trace.js';

export type { Embedding } from '@web/editor/tests/core/common/virtualScheduling/embedding.js';
export { drainMicrotasksEmbedding, nextMacrotask, syncEmbedding } from '@web/editor/tests/core/common/virtualScheduling/embedding.js';

export type { RunOptions, TerminationPolicy, VirtualTimeProcessorOptions } from '@web/editor/tests/core/common/virtualScheduling/processor.js';
export { VirtualTimeProcessor, untilIdle, untilTime, untilToken } from '@web/editor/tests/core/common/virtualScheduling/processor.js';

export { pushGlobalTimeApi } from '@web/editor/tests/core/common/virtualScheduling/globalTimeApi.js';
export type { CreateVirtualTimeApiOptions } from '@web/editor/tests/core/common/virtualScheduling/virtualTimeApi.js';
export { createVirtualTimeApi } from '@web/editor/tests/core/common/virtualScheduling/virtualTimeApi.js';
export { createLoggingTimeApi } from '@web/editor/tests/core/common/virtualScheduling/loggingTimeApi.js';
export type { RecordedTimerEvent } from '@web/editor/tests/core/common/virtualScheduling/recordingTimeApi.js';
export { createRecordingRealTimeApi } from '@web/editor/tests/core/common/virtualScheduling/recordingTimeApi.js';
export type { ITraceLogEntry, ITraceLogger } from '@web/editor/tests/core/common/virtualScheduling/traceLogger.js';
export { createTraceLogger } from '@web/editor/tests/core/common/virtualScheduling/traceLogger.js';
export type { RunWithFakedTimersOptions } from '@web/editor/tests/core/common/virtualScheduling/runWithFakedTimers.js';
export { runWithFakedTimers } from '@web/editor/tests/core/common/virtualScheduling/runWithFakedTimers.js';
