import { Menu, type MenuItem } from '@xlonglink/core/ui';
import { useLocation, useNavigate } from 'react-router';

export function SettingsMenu({ items }: { items: readonly MenuItem[] }) {
    const { search, hash } = useLocation();
    const navigate = useNavigate();

    return (
        <Menu
            aria-label="Settings sections"
            items={items}
            value={hash.slice(1)}
            onValueChange={(value) => {
                void navigate({ search, hash: `#${value}` });
            }}
        />
    );
}
