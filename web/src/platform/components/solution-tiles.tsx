import type { ReactNode } from 'react';
import { Stack, Tile } from '@xlonglink/core/ui';

export function SolutionTiles({ loading = false, children }: { loading?: boolean; children?: ReactNode }) {
    return (
        <Stack
            as="ul"
            aria-label="Solutions"
            aria-hidden={loading}
            direction="horizontal"
            wrap="wrap"
            align="start"
            gap={7}
        >
            {loading
                ? ['first', 'second', 'third', 'fourth'].map((key) => (
                      <li key={key}>
                          <Tile loading />
                      </li>
                  ))
                : children}
        </Stack>
    );
}
