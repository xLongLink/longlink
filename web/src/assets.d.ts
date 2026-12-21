/// <reference types="bun" />

declare module '*?raw' {
    const text: string;
    export default text;
}
declare module '*.css';

declare module '*.mdx' {
    const Page: import('react').ComponentType<{ components?: Record<string, import('react').ElementType> }>;
    export default Page;
}
