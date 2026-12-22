// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import { download, request, requestError } from '@/views/host';

afterEach(() => {
    // Restore the HTTP transport after each response-loading test.
    vi.restoreAllMocks();
});

function observeMultipart() {
    const observed: { form?: FormData; contentType?: string | null } = {};

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        if (!(input instanceof Request)) throw new Error('Expected HTTP request');
        observed.contentType = input.headers.get('Content-Type');
        observed.form = await input.formData();
        return new Response(null, { status: 204 });
    });
    return observed;
}

async function expectFile(form: FormData) {
    const file = form.get('file');
    if (!(file instanceof Blob)) throw new Error('Expected uploaded blob');
    expect(await file.text()).toBe('contents');
}

it.each([false, true])('sends explicit multipart data with populated=%s', async (populated) => {
    // Arrange
    const observed = observeMultipart();

    // Act
    await request(
        'https://solution.example/',
        {
            type: 'request',
            id: 0,
            path: 'items',
            method: 'POST',
            form: populated
                ? [
                      ['tag', 'first'],
                      ['tag', 'second'],
                      ['file', new Blob(['contents'])]
                  ]
                : []
        },
        new AbortController().signal
    );

    // Assert
    if (!observed.form) throw new Error('Expected multipart data');
    expect(observed.contentType).toMatch(/^multipart\/form-data; boundary=/u);
    expect(observed.form.getAll('tag')).toEqual(populated ? ['first', 'second'] : []);
    if (!populated) {
        expect([...observed.form]).toEqual([]);
        return;
    }
    await expectFile(observed.form);
});

it.each([
    { media: 'IMAGE/PNG; charset=binary', expected: 'image/png' },
    { media: 'audio/ogg', expected: 'audio/ogg' },
    { media: 'video/mp4', expected: 'video/mp4' },
    { media: 'application/xml', expected: 'application/xml' },
    { media: 'image/svg+xml', expected: 'image/svg+xml' },
    { media: 'IMAGE/SVG+XML; charset=utf-8', expected: 'image/svg+xml' },
    { media: 'image/svg', expected: 'application/octet-stream' }
])('admits $media as $expected without changing attachment bytes', async ({ media, expected }) => {
    // Arrange
    const bytes = new Uint8Array([0, 255, 60, 62]);
    vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () => new Response(bytes, { headers: { 'Content-Type': media } })
    );
    const controller = new AbortController();

    // Act
    const body = await request(
        'https://solution.example/',
        { type: 'request', id: 0, path: 'attachment.png', method: 'GET', binary: true },
        controller.signal
    );

    // Assert
    if (!(body instanceof Blob)) throw new Error('Expected binary response');
    expect(body.type).toBe(expected);
    expect(new Uint8Array(await body.arrayBuffer())).toEqual(bytes);
});

function observeDownload() {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:download');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
    const click = vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function activateLink(
        this: HTMLAnchorElement
    ) {
        expect(this.isConnected).toBe(true);
        expect(this.href).toBe('blob:download');
        expect(this.download).toBe('attachment.svg');
    });
    return {
        revoke,
        async expectAttachment(svg: string) {
            expect(click).toHaveBeenCalledTimes(1);
            expect(create).toHaveBeenCalledTimes(1);
            const body = create.mock.calls[0]?.[0];
            if (!(body instanceof Blob)) throw new Error('Expected download blob');
            expect(body.type).toBe('application/octet-stream');
            expect(await body.text()).toBe(svg);
        }
    };
}

it('downloads SVG as inert attachment bytes and releases its link and URL', async () => {
    // Arrange
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>active()</script></svg>';
    vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () => new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } })
    );
    const link = observeDownload();

    // Act
    await download(
        'https://solution.example/',
        { type: 'download', id: 0, path: 'attachment.svg', filename: 'attachment.svg' },
        new AbortController().signal
    );

    // Assert
    await link.expectAttachment(svg);
    expect(document.querySelector('a, svg, script, iframe, object, embed')).toBeNull();
    await vi.waitFor(() => expect(link.revoke).toHaveBeenCalledExactlyOnceWith('blob:download'));
});

it.each([
    {
        name: 'server diagnostics',
        cause: new ApiError('Database password: server-secret', 500, 'https://internal.example/items'),
        expected: { message: 'The server could not complete the request. Please try again.', status: 500, url: '' }
    },
    {
        name: 'network diagnostics',
        cause: new TypeError('Fetch failed at https://internal.example/items?token=transport-secret'),
        expected: { message: 'Solution request failed. Please try again.', status: 0, url: '' }
    },
    {
        name: 'invalid JSON diagnostics',
        cause: new SyntaxError('Invalid response: server-secret'),
        expected: { message: 'The Solution returned an invalid JSON response.', status: 0, url: '' }
    },
    {
        name: 'timeout diagnostics',
        cause: new DOMException('Timeout at https://internal.example/', 'TimeoutError'),
        expected: { message: 'Solution request timed out.', status: 0, url: '' }
    }
])('redacts $name before replying to the sandbox', ({ cause, expected }) => {
    // Act
    const failure = requestError(cause);

    // Assert
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).not.toBe(cause);
    expect(failure).toMatchObject(expected);
    expect(failure.cause).toBeUndefined();
    expect(failure.stack).not.toContain(cause.message);
});

it('preserves bounded client feedback without exposing transport metadata', () => {
    // Arrange
    const feedback = 'x'.repeat(1024);
    const cause = new ApiError(`${feedback}overflow`, 422, 'https://internal.example/items?token=transport-secret');

    // Act
    const failure = requestError(cause);

    // Assert
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).not.toBe(cause);
    expect(failure).toMatchObject({ message: feedback, status: 422, url: '' });
    expect(failure.cause).toBeUndefined();
    expect(failure.stack).not.toContain('overflow');
    expect(failure.stack).not.toContain(cause.url);
});
