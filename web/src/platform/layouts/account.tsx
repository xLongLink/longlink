import { Outlet } from 'react-router';
import { useLayoutEffect } from 'react';
import Content from '@/components/layouts/content';

/** Renders standalone account pages inside the shared content surface. */
export default function Account() {
    useLayoutEffect(() => {
        document.documentElement.classList.add('[scrollbar-gutter:auto]');
        return () => document.documentElement.classList.remove('[scrollbar-gutter:auto]');
    }, []);
    return (
        <Content>
            <meta name="robots" content="noindex, nofollow" />
            <Outlet />
        </Content>
    );
}
