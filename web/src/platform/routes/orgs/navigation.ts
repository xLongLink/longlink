export const organizationGroups = [
    {
        label: 'Organization',
        icon: 'briefcase',
        entries: [
            ['general', 'General', 'settings'],
            ['private-registries', 'Private registries', 'server']
        ]
    },
    {
        label: 'Billing',
        icon: 'credit-card',
        entries: [
            ['usage', 'Usage', 'graph'],
            ['payment-methods', 'Payment methods', 'credit-card'],
            ['invoices', 'Invoices', 'file']
        ]
    },
    {
        label: 'People',
        icon: 'organization',
        entries: [
            ['members', 'Members', 'organization'],
            ['invitations', 'Invitations', 'mail']
        ]
    },
    {
        label: 'Solutions',
        icon: 'extensions',
        entries: [
            ['browse', 'Browse solutions', 'extensions'],
            ['solutions', 'Manage solutions', 'settings-gear']
        ]
    }
] as const;

type Destination = (typeof organizationGroups)[number]['entries'][number][0];
export type SettingsPanel = Exclude<Destination, 'browse'>;

export function settingsPanel(hash: string): SettingsPanel {
    const panel = hash.slice(1);
    for (const { entries } of organizationGroups) {
        for (const [id] of entries) {
            if (id !== 'browse' && id === panel) return id;
        }
    }
    return 'general';
}
