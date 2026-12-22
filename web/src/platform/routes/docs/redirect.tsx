import { Navigate, useLocation } from 'react-router';

import { componentDocumentation } from '@/platform/publications';

export default function ComponentRedirect() {
    const { pathname, search, hash } = useLocation();
    const slug = pathname.replace(/\/+$/u, '').split('/').at(-1);
    const component = componentDocumentation.find((entry) => entry.slug === slug);
    if (!component) throw new Error(`Unknown View: ${slug}`);
    const anchor = slug === 'react-hooks' && hash && hash !== '#introduction' ? hash : `#${slug}`;
    return <Navigate replace to={`${component.path}/${search}${anchor}`} />;
}
