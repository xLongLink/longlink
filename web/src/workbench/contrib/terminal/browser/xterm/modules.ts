export const addonExports = {
    clipboard: 'ClipboardAddon',
    image: 'ImageAddon',
    ligatures: 'LigaturesAddon',
    progress: 'ProgressAddon',
    search: 'SearchAddon',
    serialize: 'SerializeAddon',
    unicode11: 'Unicode11Addon',
    webgl: 'WebglAddon'
} as const;

export function xtermModule(name: string) {
    return `lib/${name}.mjs`;
}
