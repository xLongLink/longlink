/* SPDX-License-Identifier: MIT */

import { bufferToStream, streamToBuffer, VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { basename, dirname, isEqual, joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import {
    EditorExtensions,
    EditorInputCapabilities,
    IEditorFactoryRegistry,
    IEditorOpenContext,
    IEditorSerializer,
    IUntypedEditorInput
} from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { IEditorGroup } from '../../../services/editor/common/editorGroupsService.js';
import {
    IEditorResolverService,
    RegisteredEditorPriority
} from '../../../services/editor/common/editorResolverService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '../../../services/environment/browser/environmentService.js';
import { IWorkingCopySaveEvent, WorkingCopyCapabilities } from '../../../services/workingCopy/common/workingCopy.js';
import { IWorkingCopyBackupService } from '../../../services/workingCopy/common/workingCopyBackup.js';
import { IWorkingCopyService } from '../../../services/workingCopy/common/workingCopyService.js';
import { AppId, appIds, apps, writable } from './registry.js';
import { acquire, asset, release, setVisible } from './runtime.js';

class CraftInput extends EditorInput {
    static readonly ID = 'workbench.input.artcraft';
    override get typeId() {
        return CraftInput.ID;
    }
    override get editorId() {
        return `artcraft.${this.app}`;
    }
    override get capabilities() {
        return EditorInputCapabilities.Singleton;
    }
    override getName() {
        return basename(this.resource);
    }
    override isDirty() {
        return this.dirty;
    }
    override matches(other: EditorInput | IUntypedEditorInput) {
        return other instanceof CraftInput
            ? this.app === other.app && isEqual(this.resource, other.resource)
            : super.matches(other);
    }
    override toUntyped(): IUntypedEditorInput {
        return { resource: this.resource, options: { override: this.editorId } };
    }

    private dirty = false;
    private revision = 0;
    private version?: { etag: string; mtime: number };
    private readonly changed = this._register(new Emitter<void>());
    private readonly saved = this._register(new Emitter<IWorkingCopySaveEvent>());
    private runtime?: Awaited<ReturnType<typeof acquire>>;
    private opening?: Promise<void>;
    private writing?: Promise<EditorInput | undefined>;
    private readonly host = document.createElement('div');

    constructor(
        readonly app: AppId,
        override readonly resource: URI,
        @IFileService private readonly files: IFileService,
        @IBrowserWorkbenchEnvironmentService private readonly environment: IBrowserWorkbenchEnvironmentService,
        @IFileDialogService private readonly dialogs: IFileDialogService,
        @IWorkingCopyBackupService
        private readonly backups: IWorkingCopyBackupService,
        @IWorkingCopyService private readonly copies: IWorkingCopyService,
        @IInstantiationService
        private readonly instantiation: IInstantiationService
    ) {
        super();
        Object.assign(this.host.style, { width: '100%', height: '100%', overflow: 'hidden' });
        this._register(
            copies.registerWorkingCopy({
                typeId: this.editorId,
                resource,
                name: this.getName(),
                capabilities: WorkingCopyCapabilities.None,
                onDidChangeDirty: this.onDidChangeDirty,
                onDidChangeContent: this.changed.event,
                onDidSave: this.saved.event,
                isDirty: () => this.dirty,
                isModified: () => this.dirty,
                save: async () => !!(await this.save()),
                revert: () => this.revert(),
                backup: async () => ({ content: bufferToStream(await this.encode(this.suggestedName())) })
            })
        );
    }

    private suggestedName() {
        return writable(this.app, this.getName())
            ? this.getName()
            : this.getName().replace(/\.[^.]+$/, '.' + apps[this.app].formats[0]);
    }

    private mark(value: boolean) {
        if (this.dirty !== value) {
            this.dirty = value;
            this._onDidChangeDirty.fire();
        }
        if (value) {
            this.revision++;
            this.changed.fire();
        }
    }

    async mount(parent: HTMLElement) {
        parent.append(this.host);
        await (this.opening ??= this.load(true).catch((error) => {
            this.opening = undefined;
            throw error;
        }));
        if (this.runtime && this.host.parentElement === parent) {
            setVisible(this.runtime, this.host, true);
        }
    }

    detach() {
        if (this.runtime) {
            setVisible(this.runtime, this.host, false);
        }
        this.host.remove();
    }

    focus() {
        this.runtime?.canvas.focus();
    }

    private async load(restore: boolean) {
        const backup = restore && (await this.backups.resolve({ resource: this.resource, typeId: this.editorId }));
        const convert = this.environment.options?.importSpreadsheet;
        const importing =
            !backup &&
            this.resource.scheme === 'vswork' &&
            this.app === 'gridcraft' &&
            !writable(this.app, this.getName()) &&
            convert;
        let data: VSBuffer;
        let version: typeof this.version;
        if (importing) {
            data = VSBuffer.wrap(await importing(this.resource));
        } else {
            const file = await this.files.readFile(this.resource);
            version = { etag: file.etag, mtime: file.mtime };
            data = backup ? await streamToBuffer(backup.value) : file.value;
        }
        const name = backup || importing ? this.suggestedName() : this.getName();
        if (
            !data.byteLength &&
            this.app !== 'lightcraft' &&
            name.toLowerCase().endsWith('.' + apps[this.app].formats[0])
        ) {
            const response = await fetch(asset(`templates/blank.${apps[this.app].formats[0]}`));
            if (!response.ok) {
                throw new Error(`Cannot load template for ${name}`);
            }
            data = VSBuffer.wrap(new Uint8Array(await response.arrayBuffer()));
        }
        if (this.isDisposed()) {
            return;
        }
        const runtime = await acquire(this.app, this.host);
        if (this.isDisposed()) {
            release(runtime);
            return;
        }
        const { canvas, api } = runtime;
        Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block', outline: 'none' });
        this.host.append(canvas);
        try {
            const bytes = new Uint8Array(data.buffer);
            if (this.app === 'filmcraft' && api.media && writable(this.app, name)) {
                type Item = { kind?: { Media?: { media?: { File?: { path?: unknown } } } } };
                const project = JSON.parse(new TextDecoder().decode(bytes)) as {
                    project?: { items?: Record<string, Item> };
                };
                const clips = new Set<string>();
                for (const item of Object.values(project.project?.items ?? {})) {
                    const path = item?.kind?.Media?.media?.File?.path;
                    if (typeof path !== 'string' || !/^\/[^/\\]+$/.test(path)) {
                        continue;
                    }
                    const ext = path.split('.').pop()?.toLowerCase();
                    if (ext && apps.filmcraft.formats.slice(1).includes(ext)) {
                        clips.add(path.slice(1));
                    }
                }
                for (const clip of clips) {
                    const uri = joinPath(dirname(this.resource), clip);
                    if (await this.files.exists(uri)) {
                        api.media(clip, (await this.files.readFile(uri)).value.buffer);
                    }
                }
            }
            if (api.open) {
                api.open(name, bytes);
            } else {
                canvas.dispatchEvent(new CustomEvent(this.app + ':open', { detail: { name, bytes: bytes.buffer } }));
            }
        } catch (error) {
            release(runtime);
            throw error;
        }
        if (this.runtime) {
            release(this.runtime);
        }
        this.runtime = runtime;
        this.version = version;
        this.mark(!!backup);
        canvas.addEventListener(api.open ? 'openwork:dirty' : this.app + ':dirty', (event) => {
            if (runtime === this.runtime && (event as CustomEvent<{ dirty: boolean }>).detail.dirty) {
                this.mark(true);
            }
        });
    }

    private async encode(name: string) {
        if (!this.runtime) {
            throw new Error('Document is still loading');
        }
        const { canvas, api } = this.runtime;
        let output: Uint8Array | undefined;
        const receive = (event: Event) => {
            const detail = (event as CustomEvent<{ name: string; bytes: Uint8Array }>).detail;
            if (detail.name === name) {
                output = new Uint8Array(detail.bytes);
            }
        };
        canvas.addEventListener(this.app + ':save', receive);
        try {
            const result = await api.execute(this.app === 'cadcraft' ? 'qsave' : 'file.save', { path: name });
            if (api.open && result instanceof Uint8Array) {
                output = result;
            }
            if (!output?.length) {
                throw new Error(`Cannot encode ${name}`);
            }
            return VSBuffer.wrap(output);
        } finally {
            canvas.removeEventListener(this.app + ':save', receive);
        }
    }

    override save(): Promise<EditorInput | undefined> {
        if (!writable(this.app, this.getName())) {
            return this.saveAs();
        }
        return (this.writing ??= this.write(this.resource).finally(() => (this.writing = undefined)));
    }

    override async saveAs() {
        const target = await this.dialogs.pickFileToSave(joinPath(dirname(this.resource), this.suggestedName()));
        if (!target) {
            return undefined;
        }
        if (!writable(this.app, basename(target))) {
            throw new Error(`Save as .${apps[this.app].formats[0]}`);
        }
        return this.write(target);
    }

    private async write(target: URI): Promise<EditorInput> {
        const same = isEqual(target, this.resource);
        if (!same && this.copies.has(target)) {
            throw new Error('Close the destination document before replacing it.');
        }
        const revision = this.revision;
        const bytes = await this.encode(basename(target));
        const stat = await this.files.writeFile(target, bytes, same ? this.version : undefined);
        if (same) {
            this.version = { etag: stat.etag, mtime: stat.mtime };
        }
        if (revision !== this.revision) {
            return this;
        }
        this.mark(false);
        this.saved.fire({});
        return same ? this : this.instantiation.createInstance(CraftInput, this.app, target);
    }

    override async revert() {
        await this.load(false);
    }
    override dispose() {
        if (this.runtime) {
            release(this.runtime);
            this.runtime = undefined;
        }
        this.host.remove();
        super.dispose();
    }
}

class CraftPane extends EditorPane {
    static readonly ID = 'workbench.editor.artcraft';
    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetry: ITelemetryService,
        @IThemeService theme: IThemeService,
        @IStorageService storage: IStorageService
    ) {
        super(CraftPane.ID, group, telemetry, theme, storage);
    }
    protected override createEditor(): void {}
    override layout(): void {}
    override async setInput(
        input: CraftInput,
        options: IEditorOptions | undefined,
        context: IEditorOpenContext,
        token: CancellationToken
    ) {
        this.clearInput();
        await super.setInput(input, options, context, token);
        if (!token.isCancellationRequested && this.input === input) {
            await input.mount(this.getContainer()!);
        }
    }
    override focus() {
        if (this.input instanceof CraftInput) {
            this.input.focus();
        }
    }
    override clearInput() {
        if (this.input instanceof CraftInput) {
            this.input.detach();
        }
        super.clearInput();
    }
}

class Serializer implements IEditorSerializer {
    canSerialize() {
        return true;
    }
    serialize(input: CraftInput) {
        return JSON.stringify([input.app, input.resource]);
    }
    deserialize(service: IInstantiationService, value: string) {
        const [app, resource] = JSON.parse(value) as [AppId, import('@vswork/core/common/uri.js').UriComponents];
        return appIds.includes(app) ? service.createInstance(CraftInput, app, URI.revive(resource)) : undefined;
    }
}

class CraftEditors extends Disposable {
    constructor(
        @IEditorResolverService resolver: IEditorResolverService,
        @IInstantiationService service: IInstantiationService,
        @IFileService files: IFileService
    ) {
        super();
        for (const app of appIds) {
            for (const ext of apps[app].formats) {
                const primary =
                    ext === apps[app].formats[0] ||
                    ['doc', 'odt', 'rtf', 'xls', 'ods', 'ppt', 'dwg', 'psd'].includes(ext);
                this._register(
                    resolver.registerEditor(
                        `*.${ext}`,
                        {
                            id: `artcraft.${app}`,
                            label: apps[app].name,
                            priority: primary ? RegisteredEditorPriority.default : RegisteredEditorPriority.option
                        },
                        { singlePerResource: true, canSupportResource: (uri) => files.hasProvider(uri) },
                        {
                            createEditorInput: ({ resource }) => ({
                                editor: service.createInstance(CraftInput, app, resource)
                            })
                        }
                    )
                );
            }
        }
    }
}

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(CraftPane, CraftPane.ID, 'ArtCraft'),
    [new SyncDescriptor(CraftInput)]
);
Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(CraftInput.ID, Serializer);
registerWorkbenchContribution2('workbench.contrib.artcraft', CraftEditors, WorkbenchPhase.BlockStartup);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'artcraft.newDocument',
                title: localize2('newCraftDocument', 'New ArtCraft Document'),
                f1: true,
                menu: { id: MenuId.NewFile, group: 'file' }
            });
        }

        async run(accessor: ServicesAccessor) {
            const dialogs = accessor.get(IFileDialogService);
            const files = accessor.get(IFileService);
            const editors = accessor.get(IEditorService);
            const choices = appIds
                .filter((app) => app !== 'lightcraft')
                .map((app) => ({ app, label: apps[app].document, description: apps[app].name }));
            const choice = await accessor.get(IQuickInputService).pick(choices, { canPickMany: false });
            if (!choice) {
                return;
            }
            const ext = apps[choice.app].formats[0];
            const target = await dialogs.pickFileToSave(joinPath(await dialogs.defaultFilePath(), `Untitled.${ext}`));
            if (!target) {
                return;
            }
            if (
                !basename(target)
                    .toLowerCase()
                    .endsWith('.' + ext)
            ) {
                throw new Error(`Use a .${ext} filename`);
            }
            const response = await fetch(asset(`templates/blank.${ext}`));
            if (!response.ok) {
                throw new Error(`Cannot load ${ext} template`);
            }
            await files.createFile(target, VSBuffer.wrap(new Uint8Array(await response.arrayBuffer())));
            await editors.openEditor({
                resource: target,
                options: { override: `artcraft.${choice.app}`, pinned: true }
            });
        }
    }
);
