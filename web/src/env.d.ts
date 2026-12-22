interface ImportMetaEnv {
    readonly SITE_URL?: string;
    readonly VERSION?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
