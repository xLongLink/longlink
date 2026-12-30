// The WebWorker library omits V8's stack trace API.
interface ErrorConstructor {
    captureStackTrace(targetObject: object, constructorOpt?: Function): void;
    stackTraceLimit: number;
}
