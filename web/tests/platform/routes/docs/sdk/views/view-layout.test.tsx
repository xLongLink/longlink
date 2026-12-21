// @vitest-environment happy-dom
import { act } from 'react';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../../../../render';
import userEvent from '@testing-library/user-event';
import { RequestContext } from '@/views/capabilities';
import InputPage from '@/platform/routes/docs/sdk/views/input.mdx';
import ViewLayout, { ExampleWindow } from '@/platform/routes/docs/sdk/views/view-layout';

function expectButtonProperties(output: HTMLElement) {
    expect(output.textContent).not.toContain('Order details');
    expect(output.querySelector('table')?.getAttribute('aria-label')).toBe('Button properties');
    const labelReference = output.querySelector('table[aria-label="ButtonGroupText properties"]');
    expect(labelReference).not.toBeNull();
    const separatorReference = output.querySelector('table[aria-label="ButtonGroupSeparator properties"]');
    expect(separatorReference).not.toBeNull();
}

async function openProperties(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const propertiesTab = [...output.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        (tab) => tab.textContent === 'Properties'
    );
    if (!propertiesTab) throw new Error('Expected properties tab');

    // Act
    await act(async () => user.click(propertiesTab));
}

async function collapseAttribution(output: HTMLElement) {
    const attribution = output.querySelector<HTMLDetailsElement>('details.maplibregl-ctrl-attrib');
    const showCode = output.querySelector<HTMLElement>('[role="switch"][aria-label="Show code"]');
    if (!attribution || !showCode) throw new Error('Expected map attribution and code switch');

    attribution.open = true;
    attribution.classList.remove('maplibregl-attrib-empty');
    attribution.classList.add('maplibregl-compact', 'maplibregl-compact-show');

    await vi.waitFor(() => expect(attribution.open).toBe(false));
    expect(attribution.classList.contains('maplibregl-compact-show')).toBe(false);
    return { attribution, showCode };
}

async function editPreview(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const input = output.querySelector<HTMLInputElement>('form input[name="name"]');
    const toggle = output.querySelector<HTMLElement>('[role="switch"][aria-label="Show code"]');
    const form = output.querySelector('form');

    if (!input || !toggle || !form) throw new Error('Expected preview form and code switch');
    await act(async () => user.clear(input));
    await act(async () => user.type(input, 'Keep this draft'));
    return { input, toggle, form };
}

it('switches to the shared reference without losing published props or companion tables', async () => {
    const user = userEvent.setup();

    await withMounted(
        <ViewLayout name="Button" relatedComponents={['ButtonGroup']}>
            <p>Order details</p>
        </ViewLayout>,
        async (output) => {
            const elements = output.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            if (elements.length < 2) throw new Error('Expected example and properties tabs');
            const [exampleTab, propertiesTab] = elements;
            expect(output.querySelector('[role="tabpanel"]')?.textContent).toContain('Order details');
            expect(output.querySelector('table')).toBeNull();
            await act(async () => user.click(propertiesTab));
            expectButtonProperties(output);

            await act(async () => user.click(exampleTab));
            expect(output.querySelector('[role="tabpanel"]')?.textContent).toContain('Order details');
            expect(output.querySelector('table')).toBeNull();
        }
    );
});

it('shows authored hook properties without copying them to an absent companion reference', async () => {
    // Arrange
    const user = userEvent.setup();

    await withMounted(
        <ViewLayout
            name="useApi"
            relatedComponents={['MissingCompanion']}
            properties={[
                { name: 'path', type: 'string' },
                { name: 'data', type: 'ViewData', default: [] }
            ]}
        >
            <p>Hook example</p>
        </ViewLayout>,
        async (output) => {
            await openProperties(output, user);

            // Assert
            expect(output.textContent).not.toContain('Hook example');
            const tables = output.querySelectorAll('table');
            expect(tables).toHaveLength(1);
            expect(tables[0]?.getAttribute('aria-label')).toBe('useApi properties');
            const rows = tables[0]?.querySelectorAll('tbody tr');
            expect(rows?.[0]?.querySelector('td')?.textContent).toContain('path');
            expect(rows?.[0]?.querySelector('td:nth-child(2)')?.textContent).toBe('string');
            expect(rows?.[1]?.querySelector('td:last-child')?.textContent).toBe('[]');
        }
    );
});

it('collapses the map preview attribution when it becomes available and leaves it open after reopening', async () => {
    const user = userEvent.setup();

    await withMounted(
        <ExampleWindow
            title="Street map"
            isMap
            preview={<details className="maplibregl-ctrl-attrib maplibregl-attrib-empty" />}
        >
            <pre>{'<StreetMap />'}</pre>
        </ExampleWindow>,
        async (output) => {
            const { attribution, showCode } = await collapseAttribution(output);

            attribution.open = true;
            attribution.classList.add('maplibregl-compact-show');
            await act(async () => user.click(showCode));
            await act(async () => user.click(showCode));

            expect(output.querySelector('details.maplibregl-ctrl-attrib')).toBe(attribution);
            expect(attribution.open).toBe(true);
            expect(attribution.classList.contains('maplibregl-compact-show')).toBe(true);
        }
    );
});

it('keeps an edited form preview local through code toggles and submission', async () => {
    const user = userEvent.setup();
    const request = vi.fn().mockResolvedValue({});

    await withMounted(
        <RequestContext value={request}>
            <InputPage />
        </RequestContext>,
        async (output) => {
            const { input, toggle, form } = await editPreview(output, user);

            await act(async () => user.click(toggle));
            expect(output.querySelector('pre code.language-jsx')?.textContent).toContain('<Input ');
            await act(async () => user.keyboard(' '));
            expect(output.querySelector('pre code.language-jsx')).toBeNull();
            expect(output.querySelector('form input[name="name"]')).toBe(input);

            const submission = new Event('submit', { bubbles: true, cancelable: true });

            await act(async () => {
                form.dispatchEvent(submission);
            });

            expect(submission.defaultPrevented).toBe(true);
            expect(input.value).toBe('Keep this draft');
        }
    );
    expect(request).not.toHaveBeenCalled();
});
