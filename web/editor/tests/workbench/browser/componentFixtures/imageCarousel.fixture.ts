/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension, getWindow } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { mock } from '@vswork/core/tests/common/mock.js';

import { ImageCarouselEditor } from '../../../../../src/vs/workbench/contrib/imageCarousel/browser/imageCarouselEditor.js';
import { ImageCarouselEditorInput } from '../../../../../src/vs/workbench/contrib/imageCarousel/browser/imageCarouselEditorInput.js';
import {
    ICarouselImage,
    IImageCarouselCollection
} from '../../../../../src/vs/workbench/contrib/imageCarousel/browser/imageCarouselTypes.js';
import { IEditorGroup } from '../../../../../src/vs/workbench/services/editor/common/editorGroupsService.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from './fixtureUtils.js';
import '../../../../../src/vs/workbench/contrib/imageCarousel/browser/media/imageCarousel.css';
import { Schemas } from '@vswork/core/common/network.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { NullFileSystemProvider } from '@vswork/platform/tests/files/common/nullFileSystemProvider.js';
import {
    ISharedWebContentExtractorService,
    NullSharedWebContentExtractorService
} from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';

import { IWebviewService } from '../../../../../src/vs/workbench/contrib/webview/browser/webview.js';

function createSolidPng(r: number, g: number, b: number, width: number = 64, height: number = 64): VSBuffer {
    const canvas = mainWindow.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1];
    return VSBuffer.wrap(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
}

function createTestImages(): ICarouselImage[] {
    return [
        { id: 'img-1', name: 'Red', mimeType: 'image/png', data: createSolidPng(220, 50, 50), caption: 'A red image' },
        {
            id: 'img-2',
            name: 'Green',
            mimeType: 'image/png',
            data: createSolidPng(50, 180, 50),
            caption: 'A green image'
        },
        { id: 'img-3', name: 'Blue', mimeType: 'image/png', data: createSolidPng(50, 80, 220) },
        {
            id: 'img-4',
            name: 'Yellow',
            mimeType: 'image/png',
            data: createSolidPng(230, 210, 50),
            caption: 'A yellow image'
        },
        { id: 'img-5', name: 'Purple', mimeType: 'image/png', data: createSolidPng(150, 50, 200) }
    ];
}

function createMockEditorGroup(): IEditorGroup {
    return new (class extends mock<IEditorGroup>() {
        override windowId = mainWindow.vscodeWindowId;
    })();
}

async function renderCarousel(
    context: ComponentFixtureContext,
    collection: IImageCarouselCollection,
    startIndex: number = 0
): Promise<void> {
    const { container, disposableStore, theme } = context;

    container.style.width = '600px';
    container.style.height = '500px';

    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (registration) => {
            registerWorkbenchServices(registration);
            const { defineInstance } = registration;
            const fileService = new FileService(new NullLogService());
            disposableStore.add(fileService.registerProvider(Schemas.file, new NullFileSystemProvider()));
            disposableStore.add(fileService);
            defineInstance(IFileService, fileService);
            defineInstance(IWebviewService, new (class extends mock<IWebviewService>() {})());
            defineInstance(IFileDialogService, new (class extends mock<IFileDialogService>() {})());
            defineInstance(ISharedWebContentExtractorService, new NullSharedWebContentExtractorService());
            defineInstance(IWebWorkerService, new (class extends mock<IWebWorkerService>() {})());
        }
    });

    const editor = disposableStore.add(
        instantiationService.createInstance(ImageCarouselEditor, createMockEditorGroup())
    );
    editor.create(container);
    editor.layout(new Dimension(600, 500));

    const input = disposableStore.add(new ImageCarouselEditorInput(collection, startIndex));
    await editor.setInput(input, undefined, {}, CancellationToken.None);

    const expectedImageCount = 1 + collection.sections.reduce((count, section) => count + section.images.length, 0);
    for (let frame = 0; frame < 120; frame++) {
        if (container.querySelector('.thumbnail.broken')) {
            throw new Error('The carousel fixture failed to load a thumbnail');
        }
        const images = [...container.querySelectorAll('img')];
        if (images.length === expectedImageCount && images.every((image) => image.hasAttribute('src'))) {
            await Promise.all(images.map((image) => image.decode()));
            return;
        }
        await new Promise<void>((resolve) => {
            getWindow(container).requestAnimationFrame(() => resolve());
        });
    }
    throw new Error(`The carousel fixture did not load all ${expectedImageCount} images`);
}

function singleSectionCollection(): IImageCarouselCollection {
    return {
        id: 'fixture-single',
        title: 'Test Carousel',
        sections: [{ title: 'All Images', images: createTestImages() }]
    };
}

function multiSectionCollection(): IImageCarouselCollection {
    const images = createTestImages();
    return {
        id: 'fixture-multi',
        title: 'Multi-Section Carousel',
        sections: [
            { title: 'Warm Colors', images: [images[0], images[3]] },
            { title: 'Cool Colors', images: [images[2], images[4]] },
            { title: 'Nature', images: [images[1]] }
        ]
    };
}

function singleImageCollection(): IImageCarouselCollection {
    const images = createTestImages();
    return { id: 'fixture-single-image', title: 'Single Image', sections: [{ title: '', images: [images[0]] }] };
}

export default defineThemedFixtureGroup(
    { path: 'imageCarousel/' },
    {
        SingleSection: defineComponentFixture({
            deferPaint: true,
            virtualTime: { enabled: false },
            render: (ctx) => renderCarousel(ctx, singleSectionCollection())
        }),
        SingleSectionMiddleImage: defineComponentFixture({
            deferPaint: true,
            virtualTime: { enabled: false },
            render: (ctx) => renderCarousel(ctx, singleSectionCollection(), 2)
        }),
        MultipleSections: defineComponentFixture({
            deferPaint: true,
            virtualTime: { enabled: false },
            render: (ctx) => renderCarousel(ctx, multiSectionCollection())
        }),
        SingleImage: defineComponentFixture({
            deferPaint: true,
            virtualTime: { enabled: false },
            render: (ctx) => renderCarousel(ctx, singleImageCollection())
        })
    }
);
