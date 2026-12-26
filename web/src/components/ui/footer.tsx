import { Wordmark } from '@xlonglink/core/brand';
import { Box, Link, Separator, Stack, Text } from '@xlonglink/core/ui';
import { Package } from 'lucide-react';
import { Link as RouterLink } from 'react-router';

import { GitHubIcon } from '@/components/svg/github';
import { LinkedInIcon } from '@/components/svg/linkedin';

const legal = [
    { href: 'mailto:info@longlink.dev', label: 'Contact' },
    { href: '/impressum/', label: 'Impressum' },
    { href: '/terms/', label: 'Terms' },
    { href: '/privacy/', label: 'Privacy' }
];

export function Footer() {
    return (
        <Stack as="footer" gap={0}>
            <Separator />
            <Box paddingInline={6} paddingBlock={10}>
                <div className="grid items-center justify-items-center gap-6 md:grid-cols-[1fr_auto_1fr] md:justify-items-start">
                    <Stack direction="horizontal" align="end" gap={3}>
                        <RouterLink to="/" aria-label="LongLink home">
                            <Wordmark size="md" />
                        </RouterLink>
                        <Text size="sm" tone="muted">
                            {import.meta.env?.VERSION ?? 'v0.0.0'}
                        </Text>
                    </Stack>
                    <Stack as="ul" direction="horizontal" align="center" justify="center">
                        <li>
                            <Link
                                href="https://www.linkedin.com/company/longlink"
                                aria-label="LinkedIn"
                                target="_blank"
                            >
                                <LinkedInIcon aria-hidden />
                            </Link>
                        </li>
                        <li>
                            <Link href="https://github.com/xLongLink/longlink" aria-label="GitHub" target="_blank">
                                <GitHubIcon aria-hidden />
                            </Link>
                        </li>
                        <li>
                            <Link href="https://www.npmjs.com/package/longlink" aria-label="npm" target="_blank">
                                <Package aria-hidden />
                            </Link>
                        </li>
                    </Stack>
                    <div className="md:justify-self-end">
                        <Stack
                            as="nav"
                            aria-label="Legal navigation"
                            direction="horizontal"
                            wrap="wrap"
                            justify="center"
                            gap={4}
                        >
                            {legal.map((link) => (
                                <Link key={link.href} href={link.href}>
                                    {link.label}
                                </Link>
                            ))}
                        </Stack>
                    </div>
                </div>
            </Box>
        </Stack>
    );
}
