import { Package } from 'lucide-react';
import { Link as RouterLink } from 'react-router';
import { Wordmark } from '@/components/ui/wordmark';
import { GitHubIcon } from '@/components/svg/github';
import { LinkedInIcon } from '@/components/svg/linkedin';
import { Box, Link, Separator, Stack, Text } from '@xlonglink/core/ui';

const pages = [
    { href: '/docs/', label: 'Documentation' },
    { href: '/solutions/', label: 'Solutions' },
    { href: '/explore/', label: 'Explore' },
    { href: '/pricing/', label: 'Pricing' },
    { href: '/login/', label: 'Sign In' }
];

const legal = [
    { href: 'mailto:info@longlink.dev', label: 'Contact' },
    { href: '/impressum/', label: 'Impressum' },
    { href: '/terms/', label: 'Terms' },
    { href: '/privacy/', label: 'Privacy' }
];

function FooterNavigation({ label, links }: { label: string; links: typeof pages }) {
    return (
        <Stack as="nav" aria-label={label} direction="horizontal" wrap="wrap" justify="center" gap={4}>
            {links.map((link) => (
                <Link key={link.href} tone="muted" href={link.href}>
                    {link.label}
                </Link>
            ))}
        </Stack>
    );
}

export function Footer({ maxWidth = 'var(--container-5xl)' }: { maxWidth?: number | string }) {
    return (
        <Stack as="footer" gap={0}>
            <Separator />
            <Box justify="center" paddingInline={6} paddingBlock={10}>
                <Box width="100%" maxWidth={maxWidth}>
                    <Stack gap={6}>
                        <Stack direction="horizontal" adaptive align="center" justify="between" gap={4}>
                            <Stack direction="horizontal" align="center" justify="center" wrap="wrap" gap={4}>
                                <RouterLink to="/" aria-label="LongLink home">
                                    <Wordmark />
                                </RouterLink>
                                <SocialLinks />
                            </Stack>
                            <FooterNavigation label="Footer navigation" links={pages} />
                        </Stack>
                        <Separator />
                        <Stack direction="horizontal" adaptive align="center" justify="between">
                            <Text as="p" size="sm" tone="muted" align="center">
                                LongLink LLC - 2026 - {import.meta.env?.VERSION ?? 'v0.0.0'}
                            </Text>
                            <FooterNavigation label="Legal navigation" links={legal} />
                        </Stack>
                    </Stack>
                </Box>
            </Box>
        </Stack>
    );
}

function SocialLinks() {
    return (
        <Stack as="ul" direction="horizontal" align="center">
            <li>
                <Link
                    tone="muted"
                    href="https://www.linkedin.com/company/longlink"
                    aria-label="LinkedIn"
                    target="_blank"
                >
                    <LinkedInIcon aria-hidden />
                </Link>
            </li>
            <li>
                <Link tone="muted" href="https://github.com/xLongLink/longlink" aria-label="GitHub" target="_blank">
                    <GitHubIcon aria-hidden />
                </Link>
            </li>
            <li>
                <Link tone="muted" href="https://pypi.org/project/longlink/" aria-label="PyPI" target="_blank">
                    <Package aria-hidden />
                </Link>
            </li>
        </Stack>
    );
}
