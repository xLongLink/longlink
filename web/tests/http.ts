import { vi } from 'vitest';

export function mockFetch(handle: (request: Request, path: string) => Response | Promise<Response>) {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        return await handle(request, new URL(request.url).pathname);
    });
}
