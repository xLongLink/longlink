import * as React from 'react';

export const useState: typeof React.useState = React.useState;
export const useEffect: typeof React.useEffect = React.useEffect;
export const useMemo: typeof React.useMemo = React.useMemo;
export const useRef: typeof React.useRef = React.useRef;

export type { ViewData } from './protocol';
export type FrontendElement = React.JSX.Element;
export type FrontendElementType = React.JSX.ElementType;
