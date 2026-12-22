import { expect, it } from 'vitest';

// @vitest-environment happy-dom
import { compileView } from '@/views/compiler';

import { renderStatic } from '../../render';

it.each([
    ['href="/orders" onClick={() => {}}', 'only one'],
    ['href="/orders" selected={false} onSelectedChange={() => {}}', 'only one'],
    ['onClick={() => {}} selected={true} onSelectedChange={() => {}}', 'only one'],
    ['selected={false}', 'both selected and onSelectedChange'],
    ['onSelectedChange={() => {}}', 'both selected and onSelectedChange'],
    ['target="_blank"', 'target requires href']
])('rejects ambiguous or incomplete Card props in JSX: %s', async (props, message) => {
    // Arrange
    const View = await compileView(`export default function Example() { return <Card ${props} />; }`);
    // Act and assert
    expect(() => renderStatic(<View params={{}} />)).toThrow(message);
});
