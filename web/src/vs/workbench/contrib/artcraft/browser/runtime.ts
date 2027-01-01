/* SPDX-License-Identifier: MIT */

import { getWindow } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { FileAccess } from '@vswork/core/common/network.js';

import { type AppId, apps } from '@/vs/workbench/contrib/artcraft/browser/registry.js';

type Api = {
    execute(command: string, params: { path?: string; force?: boolean }): Promise<unknown>;
    open?(name: string, bytes: Uint8Array): void;
    media?(name: string, bytes: Uint8Array): void;
};
type Runtime = { app: AppId; canvas: HTMLCanvasElement; api: Api };
type DocumentModule = {
    document_ready(): boolean;
    document_open(name: string, bytes: Uint8Array): void;
    document_media?: Api['media'];
    document_save(name: string): Uint8Array<ArrayBuffer>;
    document_dirty(): boolean;
    document_close(): void;
    document_restart?(canvas: HTMLCanvasElement): Promise<void>;
};
type Module = { default(options: { module_or_path: WebAssembly.Module }): Promise<unknown> } & (
    { document_ready?: undefined } | (DocumentModule & { start?(input: string | Uint8Array): Promise<void> })
);

let idleMaterial: (Module & DocumentModule) | undefined;
let materialExpiry: number | undefined;
const starting = new Map<AppId, Promise<void>>();
const compiled = new Map<AppId, WeakRef<WebAssembly.Module>>();
export function asset(path: string) {
    return FileAccess.asBrowserUri(`vs/artcraft/${path}`).toString(true);
}
async function compile(app: AppId) {
    const cached = compiled.get(app)?.deref();
    if (cached) return cached;
    const response = await fetch(asset(`${app}/${app}_bg.wasm`));
    if (!response.ok) throw new Error(`Cannot load ${app}: ${response.status}`);
    const binary =
        response.headers.get('Content-Type') === 'application/wasm'
            ? await WebAssembly.compileStreaming(response)
            : await WebAssembly.compile(await response.arrayBuffer());
    compiled.set(app, new WeakRef(binary));
    return binary;
}

function documentApi(module: Module & DocumentModule, canvas: HTMLCanvasElement): Api {
    let dirty = false;
    function sync() {
        const next = module.document_dirty();
        if (next === dirty) {
            return;
        }
        dirty = next;
        canvas.dispatchEvent(new CustomEvent('openwork:dirty', { detail: { dirty } }));
    }
    const targetWindow = getWindow(canvas);
    const timer = targetWindow.setInterval(sync, 100);
    canvas.addEventListener(
        'openwork:dispose',
        () => {
            targetWindow.clearInterval(timer);
            const restartable = module.document_restart && module.document_ready();
            module.document_close();
            // Keep one parsed node library briefly, never a live MaterialCraft session.
            if (restartable && !idleMaterial) {
                idleMaterial = module;
                materialExpiry = mainWindow.setTimeout(() => (idleMaterial = undefined), 30000);
            }
        },
        { once: true }
    );
    return {
        open: module.document_open.bind(module),
        media: module.document_media,
        execute(command, { path }) {
            return asPromise(() => {
                if (command !== 'file.save' || !path) {
                    throw new Error('Invalid save request');
                }
                const bytes = module.document_save(path);
                sync();
                return bytes;
            });
        }
    };
}

function holdCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
    Object.assign(canvas.style, {
        position: 'fixed',
        visibility: 'hidden',
        width: `${width}px`,
        height: `${height}px`
    });
    canvas.ownerDocument.body.append(canvas);
}

function restoreCanvas(canvas: HTMLCanvasElement) {
    canvas.inert = false;
    for (const key of ['position', 'visibility', 'width', 'height']) {
        canvas.style.removeProperty(key);
    }
}

export function setVisible({ app, canvas }: Runtime, host: HTMLElement, show: boolean) {
    // Resizing to zero and back forces two synchronous paints in eframe.
    if (
        !['wordcraft', 'gridcraft', 'deckcraft', 'pdfcraft', 'vectorcraft', 'photocraft', 'designcraft'].includes(app)
    ) {
        return;
    }
    if (show && canvas.inert) {
        restoreCanvas(canvas);
        host.append(canvas);
    } else if (!show && !canvas.inert && canvas.width && canvas.height) {
        const scale = getWindow(canvas).devicePixelRatio;
        canvas.inert = true;
        holdCanvas(canvas, canvas.width / scale, canvas.height / scale);
    }
}

async function start(app: AppId, host: HTMLElement) {
    const label = apps[app].name;
    const [bindings, binary] = await Promise.all([
        import(asset(`${app}/${app}.js`)) as Promise<{ default(): Module }>,
        compile(app)
    ]);
    const reuse = app === 'materialcraft' ? idleMaterial : undefined;
    if (reuse) {
        mainWindow.clearTimeout(materialExpiry);
        idleMaterial = undefined;
    }
    const module: Module = reuse ?? bindings.default();
    const canvas = mainWindow.document.createElement('canvas');
    canvas.dataset.host = 'page';
    canvas.dataset.control = '';
    canvas.id = app + '_canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', label);
    const ready = Promise.withResolvers<void>();
    if (!module.document_ready) {
        canvas.addEventListener(app + ':ready', () => ready.resolve(), { once: true });
    }
    canvas.addEventListener(
        app + ':failed',
        (event) => ready.reject(new Error((event as CustomEvent<{ error: string }>).detail.error)),
        { once: true }
    );
    const page: Window & Partial<Record<AppId, Api>> = mainWindow;
    // Some editors fit the document to the canvas during their first frame.
    holdCanvas(canvas, host.clientWidth, host.clientHeight);
    const timer = page.setTimeout(() => ready.reject(new Error(label + ' startup timed out')), 30000);
    let frame = 0;
    let background: number | undefined;
    let stopped = false;
    try {
        const init = async () => {
            if (reuse?.document_restart) {
                await reuse.document_restart(canvas);
                if (stopped) {
                    return reuse.document_close();
                }
                return ready.resolve();
            }
            await module.default({ module_or_path: binary });
            if (module.document_ready) {
                await module.start?.(app === 'lightcraft' ? new Uint8Array() : canvas.id);
                if (stopped) {
                    return module.document_close();
                }
                // Deliver the document before eframe's ResizeObserver paints an empty canvas.
                const check = () => {
                    try {
                        if (module.document_ready()) {
                            ready.resolve();
                        } else {
                            frame = page.requestAnimationFrame(check);
                        }
                    } catch (error) {
                        ready.reject(error);
                    }
                };
                check();
                background = page.setInterval(() => {
                    if (!page.document.hidden) {
                        return;
                    }
                    page.cancelAnimationFrame(frame);
                    check();
                }, 250);
            }
        };
        await Promise.all([init(), ready.promise]);
        if (module.document_ready) {
            return { app, canvas, api: documentApi(module, canvas) };
        }
        if (!page[app]) {
            throw new Error(label + ' did not initialize');
        }
        return { app, canvas, api: page[app] };
    } catch (error) {
        stopped = true;
        if (module.document_ready) {
            module.document_close();
        } else {
            canvas.dispatchEvent(new Event('openwork:dispose'));
        }
        throw error;
    } finally {
        page.clearTimeout(timer);
        page.cancelAnimationFrame(frame);
        page.clearInterval(background);
        delete page[app];
        canvas.removeAttribute('id');
        restoreCanvas(canvas);
        canvas.remove();
    }
}

export async function acquire(app: AppId, host: HTMLElement) {
    // Only instances of the same editor share a startup canvas ID and window API.
    const previous = starting.get(app);
    const runtime = previous ? previous.then(() => start(app, host)) : start(app, host);
    starting.set(
        app,
        runtime.then(
            () => {},
            () => {}
        )
    );
    return runtime;
}

export function release(runtime: Runtime) {
    runtime.canvas.remove();
    if (runtime.canvas.inert) {
        restoreCanvas(runtime.canvas);
    }
    runtime.canvas.dispatchEvent(new Event('openwork:dispose'));
}
