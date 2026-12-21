import * as core from '@xlonglink/core/ui';
import { ReportedError } from '@/lib/reported';
import * as platform from '@/components/ui/link';
import { isCanceledRequest } from '@/lib/errors';
import { resolveExternalUrl, resolveScopedNavigationUrl } from './url';
import { useContext, type ComponentProps, type MouseEvent } from 'react';
import { DialogActivityContext, LinkNavigationContext } from './capabilities';

function handleFailure(error: unknown) {
    if (error instanceof ReportedError || isCanceledRequest(error)) return;
    throw error;
}

function run(action: () => unknown) {
    try {
        const result = action();
        if (result instanceof Promise) return result.catch(handleFailure);
        return result;
    } catch (error) {
        handleFailure(error);
    }
}

type ButtonProps = ComponentProps<typeof core.Button>;

export function Button({ onClick, ...props }: ButtonProps) {
    return <core.Button {...props} onClick={(event) => run(() => onClick?.(event))} />;
}

export function Dialog(props: Omit<ComponentProps<typeof core.Dialog>, 'onVisibilityChange'>) {
    const activity = useContext(DialogActivityContext);
    return <core.Dialog {...props} onVisibilityChange={activity ?? undefined} />;
}

function destination(
    navigation: NonNullable<React.ContextType<typeof LinkNavigationContext>>,
    href: string,
    { target, download }: { target?: string; download?: string | boolean }
) {
    const internal = resolveScopedNavigationUrl(navigation.baseUrl, href);
    const contact = URL.canParse(href) && ['mailto:', 'tel:'].includes(new URL(href).protocol);
    const attachment = download !== undefined && download !== false;
    let url = internal || '';
    if (!internal && !attachment) {
        url = contact ? new URL(href).href : (resolveExternalUrl(document.baseURI, href) ?? '');
    }
    return {
        href: url,
        attachment,
        target: !internal && !contact ? '_blank' : target,
        activate: (event: MouseEvent<HTMLAnchorElement>) => {
            if (event.defaultPrevented || !internal) return;
            if (attachment) {
                event.preventDefault();
                return run(
                    async () => await navigation.download(href, typeof download === 'string' ? download : 'attachment')
                );
            }
            if (
                (target === undefined || target === '' || target === '_self') &&
                event.button === 0 &&
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey
            ) {
                event.preventDefault();
                navigation.navigate(href);
            }
        }
    };
}

export function Link(props: ComponentProps<typeof core.Link>) {
    const navigation = useContext(LinkNavigationContext);
    if (!navigation) return <platform.Link {...props} />;
    const link = destination(navigation, props.href, props);
    return (
        <core.Link
            {...props}
            href={link.href}
            target={link.target}
            rel={`${props.rel ?? ''} noopener noreferrer`.trim()}
            onAuxClick={(event) => {
                if (link.attachment) event.preventDefault();
                props.onAuxClick?.(event);
            }}
            onClick={(event) => {
                props.onClick?.(event);
                if (props.isExternalLink !== true || link.attachment) return link.activate(event);
            }}
        />
    );
}

function MenuLink({ to, children, ...props }: Omit<ComponentProps<'a'>, 'href'> & { to: string }) {
    const navigation = useContext(LinkNavigationContext);
    if (!navigation)
        return (
            <a {...props} href={to}>
                {children}
            </a>
        );
    const link = destination(navigation, to, { target: props.target });
    return (
        <a
            {...props}
            href={link.href || undefined}
            target={link.target}
            rel="noopener noreferrer"
            onClick={(event) => {
                props.onClick?.(event);
                link.activate(event);
            }}
        >
            {children}
        </a>
    );
}

export function Dropdown(props: Omit<ComponentProps<typeof core.Dropdown>, 'link'>) {
    return <core.Dropdown {...props} link={MenuLink} />;
}

type CardProps<T = ComponentProps<typeof core.Card>> = T extends unknown ? Omit<T, 'onNavigate'> : never;

export function Card(props: CardProps) {
    const navigation = useContext(LinkNavigationContext);
    if (!navigation || props.href === undefined) return <core.Card {...props} />;
    const link = destination(navigation, props.href, { target: props.target });
    return (
        <core.Card
            {...props}
            href={link.href}
            target={link.target}
            onNavigate={(event) => {
                link.activate(event);
            }}
        />
    );
}
