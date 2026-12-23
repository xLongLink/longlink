export function actEnvironment() {
    const key = 'IS_REACT_ACT_ENVIRONMENT';
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: true });
    return {
        [Symbol.dispose]() {
            if (previous) Object.defineProperty(globalThis, key, previous);
            else Reflect.deleteProperty(globalThis, key);
        }
    };
}
