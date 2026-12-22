import { matchRoutes } from 'react-router';
import { expect, it } from 'vitest';

import routes from '@/platform/routes';

it('keeps unknown documentation URLs inside the documentation layout', () => {
    // Arrange
    const path = '/docs/sdk/views/unknown-component';

    // Act
    const matches = matchRoutes(routes, path);

    // Assert
    expect(matches?.at(-2)?.route).toMatchObject({ id: 'documentation' });
    expect(matches?.at(-1)?.route).toMatchObject({ id: 'docs-not-found' });
});

it.each([
    '/branding/assets',
    '/branding/values',
    '/branding/comunication',
    '/ch',
    '/ch/example-company',
    '/explore/companies',
    '/explore/solutions',
    '/explore/solutions/old',
    '/explore/solutions/old/orders'
])('retires %s without mounting the public application', (path) => {
    // Act
    const route = matchRoutes(routes, path)?.at(-1)?.route;

    // Assert
    expect(route).toMatchObject({ handle: 'not-found' });
});

it.each(['', '/orders/123'])('resolves UUID public solution routes with suffix %s', (suffix) => {
    // Arrange
    const organization = '00000000-0000-4000-8000-000000000004';
    const solution = '00000000-0000-4000-8000-000000000003';

    // Act
    const match = matchRoutes(routes, `/${organization}/${solution}${suffix}`)?.at(-1);

    // Assert
    expect(match?.route).toMatchObject({ id: 'public-solution' });
    expect(match?.params).toMatchObject({ organization, solution });
});
