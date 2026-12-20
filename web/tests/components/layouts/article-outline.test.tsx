// @vitest-environment happy-dom
import { it, expect } from 'vitest';
import { withMounted } from '../../render';
import { PublicArticle } from '@/components/layouts/article';

it('leaves navigation to the browser for headings with encoded fragments', async () => {
    const id = 'café #1';
    const article = {
        title: 'Reading',
        description: '',
        lastUpdated: '2026-10-16',
        editUrl: '',
        toc: [{ id, label: 'First section', level: 2 }]
    };

    await withMounted(
        <PublicArticle article={article}>
            <h2 id={id}>First section</h2>
        </PublicArticle>,
        async (output) => {
            const link = output.querySelector<HTMLAnchorElement>('nav[aria-label="On this page"] a');
            if (!link) throw new Error('Missing section link');

            const click = new MouseEvent('click', { bubbles: true, cancelable: true });
            link.dispatchEvent(click);

            expect(click.defaultPrevented).toBe(false);
            expect(link.hash).toBe('#caf%C3%A9%20%231');
        }
    );
});
