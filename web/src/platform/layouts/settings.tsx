import { useLocation, useNavigate } from 'react-router';
import { Menu, type MenuItem } from '@xlonglink/core/ui';

export function SettingsMenu({ items }: { items: readonly MenuItem[] }) {
    const { pathname, search, hash } = useLocation();
    const navigate = useNavigate();

    return (
        <Menu
            aria-label="Settings sections"
            items={items}
            value={hash.slice(1)}
            onValueChange={(value) => {
                void navigate({ pathname, search, hash: `#${value}` });
            }}
        />
    );
}
