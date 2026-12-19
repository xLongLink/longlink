/// <reference types="bun" />

declare module '*?raw' {
    const text: string;
    export default text;
}
declare module '*?inline' {
    const url: string;
    export default url;
}
declare module '*.css';
