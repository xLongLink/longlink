import type { ComponentProps } from 'react';
import * as core from '@xlonglink/core/ui/link';
import { useInRouterContext, useLinkClickHandler, useHref } from 'react-router';

type LinkProps = ComponentProps<typeof core.Link>;

export function Link(props: LinkProps) {
    const router = useInRouterContext();
    if (
        !router ||
        props.href === undefined ||
        props.href === '' ||
        (props.download !== undefined && props.download !== false) ||
        props.isExternalLink === true ||
        /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(props.href.trim())
    ) {
        return <core.Link {...props} />;
    }
    return <RouterLink {...props} />;
}

function RouterLink(props: Extract<LinkProps, { href: string }>) {
    const href = useHref(props.href);
    const navigate = useLinkClickHandler(props.href, { target: props.target });
    return (
        <core.Link
            {...props}
            href={href}
            onClick={(event) => {
                props.onClick?.(event);
                if (!event.defaultPrevented) navigate(event);
            }}
        />
    );
}
