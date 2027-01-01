import { FileAccess, nodeModulesPath } from '@/vs/base/common/network.js';

function moduleUrl(name: string) {
    return FileAccess.asBrowserUri(`${nodeModulesPath}/@xterm/${name}/lib/${name}.mjs`).toString(true);
}

export function importXterm(): Promise<typeof import('@xterm/xterm')> {
    return import(moduleUrl('xterm'));
}

const addonExports = {
    clipboard: 'ClipboardAddon',
    image: 'ImageAddon',
    ligatures: 'LigaturesAddon',
    progress: 'ProgressAddon',
    search: 'SearchAddon',
    serialize: 'SerializeAddon',
    unicode11: 'Unicode11Addon',
    webgl: 'WebglAddon'
} as const;

export interface IXtermAddonNameToCtor {
    clipboard: typeof import('@xterm/addon-clipboard').ClipboardAddon;
    image: typeof import('@xterm/addon-image').ImageAddon;
    ligatures: typeof import('@xterm/addon-ligatures').LigaturesAddon;
    progress: typeof import('@xterm/addon-progress').ProgressAddon;
    search: typeof import('@xterm/addon-search').SearchAddon;
    serialize: typeof import('@xterm/addon-serialize').SerializeAddon;
    unicode11: typeof import('@xterm/addon-unicode11').Unicode11Addon;
    webgl: typeof import('@xterm/addon-webgl').WebglAddon;
}

export class XtermAddonImporter {
    async importAddon<T extends keyof IXtermAddonNameToCtor>(name: T): Promise<IXtermAddonNameToCtor[T]> {
        const module = await import(moduleUrl(`addon-${name}`));
        const addon = module[addonExports[name]];
        if (typeof addon !== 'function') throw new Error(`Could not load xterm addon ${name}`);
        return addon;
    }
}
