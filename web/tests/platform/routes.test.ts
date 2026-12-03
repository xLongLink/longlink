import routes from '@/platform/routes';
import { matchRoutes } from 'react-router';
import { it, expect } from 'vite-plus/test';
import { brandingPaths } from '@/platform/publications';
import { clientLoader } from '@/platform/routes/companies';
import type { ClientLoaderFunctionArgs } from 'react-router';

it('keeps the legacy Communication URL routable and published', () => {
    // Arrange
    const path = '/branding/comunication';

    // Act
    const route = matchRoutes(routes, path)?.at(-1)?.route;

    // Assert
    expect(brandingPaths).toContain(path);
    expect(route && 'path' in route ? route.path : undefined).toBe(path.slice(1));
});

it('keeps unknown documentation URLs inside the documentation layout', () => {
    // Arrange
    const path = '/docs/sdk/views/unknown-component';

    // Act
    const matches = matchRoutes(routes, path);

    // Assert
    expect(matches?.at(-2)?.route).toMatchObject({ file: './layouts/documentation.tsx' });
    expect(matches?.at(-1)?.route).toMatchObject({ id: 'docs-not-found' });
});

it.each(['/explore/solutions', '/explore/solutions/old', '/explore/solutions/old/orders'])(
    'retires %s without mounting the public application',
    (path) => {
        // Act
        const route = matchRoutes(routes, path)?.at(-1)?.route;

        // Assert
        expect(route).toMatchObject({ file: '../components/layouts/not-found.tsx', id: 'retired-solutions' });
    }
);

it.each(['', '/orders/123'])('resolves UUID public solution routes with suffix %s', (suffix) => {
    // Arrange
    const organization = '00000000-0000-4000-8000-000000000004';
    const solution = '00000000-0000-4000-8000-000000000003';

    // Act
    const match = matchRoutes(routes, `/${organization}/${solution}${suffix}`)?.at(-1);

    // Assert
    expect(match?.route).toMatchObject({ file: './routes/public-solution.tsx' });
    expect(match?.params).toMatchObject({ organization, solution });
});

it.each([
    { path: '/ch', file: './routes/companies.tsx', params: {} },
    { path: '/ch/example-company', file: './routes/company.tsx', params: { slug: 'example-company' } },
    { path: '/explore/companies', file: './routes/explore-companies.tsx', params: {} }
])('resolves $path to its company entry point', ({ path, file, params }) => {
    // Act
    const match = matchRoutes(routes, path)?.at(-1);

    // Assert
    expect(match?.route).toMatchObject({ file });
    expect(match?.params).toEqual(params);
});

it('preserves directory filters when redirecting the legacy company entry point', () => {
    // Arrange
    const request = new Request('https://longlink.example/ch?search=ACME%20Ink&page=2');

    // Act
    let redirect: unknown;
    try {
        clientLoader({ request } as ClientLoaderFunctionArgs);
    } catch (error) {
        redirect = error;
    }

    // Assert
    expect(redirect).toBeInstanceOf(Response);
    expect((redirect as Response).headers.get('Location')).toBe('/explore/companies/?search=ACME%20Ink&page=2');
});
