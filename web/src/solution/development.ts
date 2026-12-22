import Cookies from 'js-cookie';

import type { DevelopmentUser } from '@/views/manifest';

export const developmentCookie = 'longlink-development-user';
const profiles = Cookies.withConverter({
    read: decodeURIComponent,
    write: (value: string) => encodeURIComponent(value)
});

/** Resolves the saved user ID to the current manifest identity, preferring write access by default. */
export function getDevelopmentUser(users: readonly DevelopmentUser[]): DevelopmentUser | undefined {
    const value = profiles.get(developmentCookie);
    let userId: unknown = null;

    if (value !== undefined && value !== '') {
        try {
            const profile: unknown = JSON.parse(value);

            if (typeof profile === 'object' && profile !== null && 'user' in profile) {
                const { user } = profile;

                if (typeof user === 'object' && user !== null && 'id' in user) userId = user.id;
            }
        } catch {
            // Invalid cookies fall back to an available manifest user.
        }
    }

    return (
        users.find((profile) => profile.user.id === userId) ??
        users.find((profile) => profile.role === 'write') ??
        users[0]
    );
}

/** Sends the manifest-defined identity only to the local Solution server. */
export function setDevelopmentUser(profile: DevelopmentUser): void {
    profiles.set(developmentCookie, JSON.stringify(profile), { path: '/', sameSite: 'strict' });
}
