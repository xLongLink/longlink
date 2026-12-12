import { cn } from 'cn';
import * as card from '@/components/shadcn/card';
import { Link } from '@/components/longlink/action/link';
import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode, SyntheticEvent } from 'react';

function preventActivation(event: SyntheticEvent) {
    event.preventDefault();
    event.stopPropagation();
}

function preventActivationKey(event: KeyboardEvent) {
    if (event.key === ' ' || event.key === 'Enter') event.preventDefault();
}

/** Surface gestures must not steal nested controls, portal events, or text selection. */
function isSurfaceActivation(event: MouseEvent<HTMLElement>) {
    const root = event.currentTarget;
    const target = event.target;

    if (event.defaultPrevented || !(target instanceof Element) || !root.contains(target)) return false;

    if (root.closest('[inert]')) return false;

    // A nested card or control owns its event, including disabled and editable controls.
    const control = target.closest(
        'a,button,input,select,textarea,summary,label,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="switch"],[role="tab"],[role="menuitem"],[role="option"],[role="combobox"],[role="listbox"],[role="slider"],[role="spinbutton"],[tabindex],[data-pressable-container]'
    );

    if (control && control !== root && root.contains(control)) return false;

    const selection = root.ownerDocument.getSelection();

    return !selection || selection.isCollapsed || !root.contains(selection.anchorNode);
}

/** Activates the card's native anchor synchronously, preserving the user's navigation gesture. */
function activateLink(event: MouseEvent<HTMLElement>) {
    if (event.defaultPrevented) return;
    event.preventDefault();

    // Use the resolved, validated destination on the primary anchor rather than the raw card href.
    const anchor = event.currentTarget.querySelector<HTMLAnchorElement>(':scope > a[href]');

    if (!anchor) return;

    // Open during the original middle-button event so the browser retains its tab and focus policy.
    if (event.button === 1) {
        const destination = new URL(anchor.href);

        if (destination.protocol !== 'http:' && destination.protocol !== 'https:') return;

        window.open(anchor.href, '_blank', 'noopener,noreferrer');

        return;
    }

    // Forward surface clicks to the primary link without crossing the asynchronous host bridge.
    anchor.dispatchEvent(
        new window.MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            button: event.button,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey
        })
    );
}

type CardInteraction =
    | {
          onClick?: (event: MouseEvent<HTMLElement>) => void;
          href?: never;
          target?: never;
          selected?: never;
          onSelectedChange?: never;
      }
    | { href: string; target?: string; onClick?: never; selected?: never; onSelectedChange?: never }
    | {
          selected: boolean;
          onSelectedChange: (selected: boolean) => void;
          onClick?: never;
          href?: never;
          target?: never;
      };

type CardProps = CardInteraction &
    Omit<ComponentProps<typeof card.Card>, 'onClick' | 'onChange' | 'className' | 'style' | 'title'> & {
        title?: ReactNode;
        description?: ReactNode;
        action?: ReactNode;
        footer?: ReactNode;
        padding?: 'default' | 'none';
        label?: string;
        disabled?: boolean;
    };

/** The surface has at most one primary interaction, independent of nested controls. */
export function Card({
    title,
    description,
    action,
    footer,
    padding = 'default',
    label = typeof title === 'string' ? title : 'Card',
    onClick,
    href,
    target,
    disabled = false,
    selected,
    onSelectedChange,
    children,
    onMouseUp,
    inert,
    ...props
}: CardProps) {
    const interactions = [href, onClick, onSelectedChange].filter((value) => value !== undefined);
    if (interactions.length > 1) throw new Error('Card accepts only one of href, onClick, or onSelectedChange.');
    if (href !== undefined && typeof href !== 'string') throw new Error('Card href must be a string.');
    if (onClick !== undefined && typeof onClick !== 'function') throw new Error('Card onClick must be a function.');
    if (
        (selected !== undefined || onSelectedChange !== undefined) &&
        (typeof selected !== 'boolean' || typeof onSelectedChange !== 'function')
    )
        throw new Error('Selectable cards require both selected and onSelectedChange.');
    if (target !== undefined && href === undefined) throw new Error('Card target requires href.');

    const interactive = interactions.length === 1;
    const blocked = disabled || inert;
    const hasBody = children != null && children !== false;

    // The surface forwards only its own gestures; native controls supply keyboard and accessibility semantics.
    return (
        <card.Card
            {...props}
            className={cn(
                interactive &&
                    'relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring [&>[data-slot=card-control]]:sr-only',
                interactive && disabled && 'cursor-default opacity-50',
                selected && 'outline-2 -outline-offset-2 outline-ring',
                padding === 'none' && 'py-0'
            )}
            style={undefined}
            data-pressable-container={interactive ? '' : undefined}
            data-selected={selected ? '' : undefined}
            data-disabled={interactive && disabled ? '' : undefined}
            inert={inert}
            onClick={
                interactive && !blocked
                    ? (event) => {
                          if (event.button !== 0 || !isSurfaceActivation(event)) return;

                          if (onSelectedChange) onSelectedChange(!selected);
                          else if (onClick) onClick(event);
                          else activateLink(event);
                      }
                    : undefined
            }
            onMouseUp={(event) => {
                onMouseUp?.(event);

                if (href !== undefined && !blocked && event.button === 1 && isSurfaceActivation(event))
                    activateLink(event);
            }}
        >
            {onSelectedChange && (
                <input
                    data-slot="card-control"
                    type="checkbox"
                    aria-label={label}
                    aria-disabled={disabled || undefined}
                    checked={selected}
                    onClick={blocked ? preventActivation : undefined}
                    onChange={() => {
                        if (!blocked) onSelectedChange(!selected);
                    }}
                    onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing || event.keyCode === 229) return;

                        if (blocked) preventActivationKey(event);
                        else if (event.key === 'Enter') {
                            event.preventDefault();
                            onSelectedChange(!selected);
                        }
                    }}
                />
            )}
            {onClick && (
                <button
                    data-slot="card-control"
                    type="button"
                    aria-label={label}
                    aria-disabled={disabled || undefined}
                    onClick={blocked ? preventActivation : onClick}
                    onKeyDown={blocked ? preventActivationKey : undefined}
                />
            )}
            {href !== undefined && (
                <Link
                    data-slot="card-control"
                    href={href}
                    disabled={blocked}
                    target={target ?? '_self'}
                    aria-label={label}
                    onKeyDown={blocked ? preventActivationKey : undefined}
                />
            )}
            {(title != null || description != null || action != null) && (
                <card.CardHeader className={cn('gap-x-3 gap-y-0', hasBody && 'border-b')}>
                    {title != null && <card.CardTitle>{title}</card.CardTitle>}
                    {description != null && <card.CardDescription>{description}</card.CardDescription>}
                    {action != null && (
                        <card.CardAction
                            className={
                                title == null && description == null ? 'col-span-2 col-start-1 w-full' : undefined
                            }
                        >
                            {action}
                        </card.CardAction>
                    )}
                </card.CardHeader>
            )}
            {hasBody && (
                <card.CardContent className={padding === 'none' ? 'flex-1 px-0' : 'flex-1'}>
                    {children}
                </card.CardContent>
            )}
            {footer != null && (
                <card.CardFooter className="justify-between gap-2 bg-transparent py-1.5 text-xs text-muted-foreground">
                    {footer}
                </card.CardFooter>
            )}
        </card.Card>
    );
}
