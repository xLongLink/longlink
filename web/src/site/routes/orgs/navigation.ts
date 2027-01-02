export const organizationGroups = [
    {
        kind: 'links',
        label: 'Organization',
        icon: 'briefcase',
        entries: [
            ['general', 'General', 'settings'],
            ['private-registries', 'Private registries', 'server']
        ]
    },
    {
        kind: 'links',
        label: 'Billing',
        icon: 'credit-card',
        entries: [
            ['usage', 'Usage', 'graph'],
            ['payment-methods', 'Payment methods', 'credit-card'],
            ['invoices', 'Invoices', 'file']
        ]
    },
    { kind: 'people', label: 'People', icon: 'organization', entries: [['members', 'Members', 'organization']] }
] as const;

export type SettingsPanel = (typeof organizationGroups)[number]['entries'][number][0];

export function settingsPanel(hash: string): SettingsPanel {
    if (hash === '#invitations' || hash.startsWith('#members/')) return 'members';
    const panel = hash.slice(1);
    for (const { entries } of organizationGroups) {
        for (const [id] of entries) {
            if (id === panel) return id;
        }
    }
    return 'general';
}
