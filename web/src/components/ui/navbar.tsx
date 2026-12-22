import * as Core from '@xlonglink/core/ui';
import type { ComponentProps } from 'react';

import { Wordmark } from '@/components/ui/wordmark';

const publicLinks: Core.NavbarItem[] = [
    { href: '/solutions/', label: 'Solutions' },
    { href: '/explore/', label: 'Explore' },
    // Restore /explore/companies/ in the navbar, footer, and sitemap when the directory launches.
    { href: '/docs/', label: 'Documentation' },
    { href: '/pricing/', label: 'Pricing' },
    { href: 'https://github.com/xLongLink/longlink', label: 'GitHub', isExternalLink: true },
    { href: '/login/', label: 'Sign In', variant: 'primary' }
];

export function Navbar(props: Pick<ComponentProps<typeof Core.Navbar>, 'controls' | 'bordered' | 'fixed'>) {
    return <Core.Navbar brand={<Wordmark />} href="/" homeLabel="LongLink home" items={publicLinks} {...props} />;
}
