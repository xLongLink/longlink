import { Check } from 'lucide-react';
import { it, expect } from 'vite-plus/test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Icon } from '@/components/longlink/display/icon';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

it.each([undefined, 'soft', 'solid'] as const)('prefers tone over the legacy variant with tile %s', (tile) => {
    // Arrange
    const client = new QueryClient();
    client.setQueryData(['icon', 'check'], Check);

    // Act
    const combined = renderToStaticMarkup(
        <QueryClientProvider client={client}>
            <Icon icon="check" tile={tile} tone="success" variant="destructive" />
        </QueryClientProvider>
    );
    const preferred = renderToStaticMarkup(
        <QueryClientProvider client={client}>
            <Icon icon="check" tile={tile} tone="success" />
        </QueryClientProvider>
    );
    const legacy = renderToStaticMarkup(
        <QueryClientProvider client={client}>
            <Icon icon="check" tile={tile} variant="destructive" />
        </QueryClientProvider>
    );

    // Assert
    expect(combined).toBe(preferred);
    expect(combined).not.toBe(legacy);
    expect(combined).not.toContain(' tone=');
    expect(combined).not.toContain(' variant=');
});
