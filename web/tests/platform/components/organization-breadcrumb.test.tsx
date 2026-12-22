// @vitest-environment happy-dom
import { expect, it } from 'vitest';

import { OrganizationBreadcrumb } from '@/components/ui/organization-breadcrumb';

import { membership, renderPlatform } from '../render';

it('uses the resolved Solution name rather than its slug for the current breadcrumb', () => {
    // Act
    const output = renderPlatform(
        <OrganizationBreadcrumb organization={membership.organization} solutionName="Order dashboard" />,
        {
            path: `/orgs/${membership.organization.id}/solutions/00000000-0000-4000-8000-000000000003`,
            resources: [],
            pattern: '/orgs/:organization/solutions/:solution/*'
        }
    );

    // Assert
    expect(output.querySelector('[aria-current="page"]')?.textContent).toContain('Order dashboard');
    expect(output.textContent).toContain('Acme');
    expect(output.querySelector('button')).toBeNull();
    expect(output.textContent).not.toContain(membership.organization.id);
    expect(output.textContent).not.toContain('00000000-0000-4000-8000-000000000003');
});

it('appends only the View path and keeps every ancestor within the resolved organization and Solution', () => {
    const solution = '00000000-0000-4000-8000-000000000003';
    const base = `/orgs/${membership.organization.id}/solutions/${solution}`;

    // Resolve real route parameters rather than showing identifier path segments as labels.
    const output = renderPlatform(
        <OrganizationBreadcrumb organization={membership.organization} solutionName="Order dashboard" />,
        {
            path: `${base}/customer-orders/pending%20review`,
            resources: [],
            pattern: '/orgs/:organization/solutions/:solution/*'
        }
    );

    expect(output.querySelector(`a[href="/orgs/${membership.organization.id}"]`)?.textContent).toBe('Acme');
    expect(output.querySelector(`a[href="${base}"]`)?.textContent).toBe('Order dashboard');
    expect(output.querySelector(`a[href="${base}/customer-orders/"]`)?.textContent).toBe('Customer Orders');
    expect(output.querySelector('[aria-current="page"]')?.textContent).toBe('Pending Review');
    expect(output.querySelector(`a[href="${base}/customer-orders/pending%20review/"]`)).toBeNull();
    expect(output.textContent).not.toContain(membership.organization.id);
    expect(output.textContent).not.toContain(solution);
});
