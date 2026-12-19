import type { JSX } from 'react';
import type * as React from 'react';

export declare const useState: typeof React.useState;
export declare const useEffect: typeof React.useEffect;
export declare const useMemo: typeof React.useMemo;
export declare const useRef: typeof React.useRef;

export * from '../src/views/index';
export type { ViewData } from '../src/views/protocol';
export type FrontendElement = JSX.Element;
export type FrontendElementType = JSX.ElementType;
