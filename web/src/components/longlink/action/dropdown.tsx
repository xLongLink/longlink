import { Button } from './button';
import { Icon } from '../display/icon';
import type { ReactElement } from 'react';
import type { IconName } from 'lucide-react/dynamic';
import * as menu from '@/components/shadcn/dropdown-menu';

type Choice = { label: string; icon?: IconName; disabled?: boolean };

export type DropdownItem =
    | (Choice & { type?: 'action'; onClick: () => void; variant?: 'default' | 'destructive'; shortcut?: string })
    | (Choice & { type: 'checkbox'; checked: boolean; onCheckedChange: (checked: boolean) => void })
    | (Choice & { type: 'submenu'; items: readonly DropdownItem[] })
    | {
          type: 'radio';
          label: string;
          value: string;
          onValueChange: (value: string) => void;
          options: readonly (Choice & { value: string })[];
      }
    | { type: 'group'; label: string; items: readonly DropdownItem[] }
    | { type: 'separator' };

type DropdownProps = {
    trigger: string | ReactElement;
    items: readonly DropdownItem[];
    align?: 'start' | 'center' | 'end';
    open?: boolean;
    defaultOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
};

function ChoiceLabel({ icon, label }: Choice) {
    return (
        <>
            {icon && <Icon icon={icon} size="sm" aria-hidden="true" />}
            {label}
        </>
    );
}

function Items({ items }: { items: readonly DropdownItem[] }) {
    return items.map((item, index) => {
        const key = item.type === 'separator' ? index : `${item.type ?? 'action'}:${item.label}`;
        switch (item.type) {
            case 'separator':
                return <menu.DropdownMenuSeparator key={key} />;
            case 'group':
                return (
                    <menu.DropdownMenuGroup key={key}>
                        <menu.DropdownMenuLabel>{item.label}</menu.DropdownMenuLabel>
                        <Items items={item.items} />
                    </menu.DropdownMenuGroup>
                );
            case 'submenu':
                return (
                    <menu.DropdownMenuSub key={key}>
                        <menu.DropdownMenuSubTrigger disabled={item.disabled} label={item.label}>
                            <ChoiceLabel {...item} />
                        </menu.DropdownMenuSubTrigger>
                        <menu.DropdownMenuSubContent>
                            <Items items={item.items} />
                        </menu.DropdownMenuSubContent>
                    </menu.DropdownMenuSub>
                );
            case 'checkbox':
                return (
                    <menu.DropdownMenuCheckboxItem
                        key={key}
                        label={item.label}
                        disabled={item.disabled}
                        checked={item.checked}
                        onCheckedChange={item.onCheckedChange}
                        closeOnClick={false}
                    >
                        <ChoiceLabel {...item} />
                    </menu.DropdownMenuCheckboxItem>
                );
            case 'radio':
                return (
                    <menu.DropdownMenuRadioGroup
                        key={key}
                        aria-label={item.label}
                        value={item.value}
                        onValueChange={item.onValueChange}
                    >
                        {item.options.map((option) => (
                            <menu.DropdownMenuRadioItem
                                key={option.value}
                                value={option.value}
                                label={option.label}
                                disabled={option.disabled}
                            >
                                <ChoiceLabel {...option} />
                            </menu.DropdownMenuRadioItem>
                        ))}
                    </menu.DropdownMenuRadioGroup>
                );
            case undefined:
            case 'action':
                return (
                    <menu.DropdownMenuItem
                        key={key}
                        label={item.label}
                        disabled={item.disabled}
                        variant={item.variant}
                        onClick={item.onClick}
                    >
                        <ChoiceLabel {...item} />
                        {item.shortcut && (
                            <menu.DropdownMenuShortcut aria-hidden="true">{item.shortcut}</menu.DropdownMenuShortcut>
                        )}
                    </menu.DropdownMenuItem>
                );
            default:
                throw new Error('Unknown Dropdown item type.');
        }
    });
}

/** Opens a menu of actions and settings from a label or custom button. */
export function Dropdown({ trigger, items, align, open, defaultOpen, onOpenChange }: DropdownProps) {
    return (
        <menu.DropdownMenu open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
            <menu.DropdownMenuTrigger
                disabled={items.length === 0}
                render={typeof trigger === 'string' ? <Button type="button">{trigger}</Button> : trigger}
            />
            <menu.DropdownMenuContent align={align} className="w-max max-w-(--available-width)">
                <Items items={items} />
            </menu.DropdownMenuContent>
        </menu.DropdownMenu>
    );
}
