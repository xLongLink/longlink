import { Link, Stack } from '@xlonglink/core/ui';

import NotFound from '@/components/layouts/not-found';

export default function NotFoundPage() {
    return (
        <main>
            <NotFound />
            <Stack direction="horizontal" justify="center" gap={4}>
                <Link href="/">LongLink home</Link>
                <Link href="/docs/" isExternalLink>
                    Documentation
                </Link>
            </Stack>
        </main>
    );
}
