import * as dicebear from '@dicebear/core';
import glyphs from '@dicebear/styles/glyphs.json' with { type: 'json' };
import waves from '@dicebear/styles/waves.json' with { type: 'json' };

import type { SiteRoute } from '@/site/paths';
import type { View } from '@/site/view';
import type { NavigationGroup } from '@/workbench/browser/session';
const wavesStyle = new dicebear.Style(waves);
const glyphsStyle = new dicebear.Style(glyphs);

export function fallbackAvatar(name: string) {
    const avatar = new dicebear.Avatar(glyphsStyle, { seed: name.trim() });
    return avatar.toDataUri();
}

export interface SidebarModel {
    directory?: View;
    id: string;
    route: SiteRoute;
    groups: NavigationGroup[];
    organizations: { id: string; name: string }[];
    user: {
        id: string;
        name: string;
        email: string;
        avatar: string;
        fallbackAvatar: string;
        administrator: boolean;
    } | null;
    navigate(href: string): void;
    createOrganization(): void;
    settings(editorSettings?: () => void): void;
    signIn(): void;
    signOut(): Promise<void>;
}

export function organizationAvatar(name: string) {
    const avatar = new dicebear.Avatar(wavesStyle, { seed: name.trim() });
    return avatar.toDataUri();
}
