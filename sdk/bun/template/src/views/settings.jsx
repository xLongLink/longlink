/* global Box, Field, Heading, Input, Menu, Select, Stack, Switch, useState */

/** Demonstrates project settings with session-local values and side navigation. */
export default function ProjectSettings() {
    // Retain local edits when the menu unmounts an inactive settings panel.
    const [company, setCompany] = useState('Acme Ink');
    const [currency, setCurrency] = useState('CHF');
    const [approvalRequired, setApprovalRequired] = useState(true);
    const [approvalThreshold, setApprovalThreshold] = useState('1000');
    const [pendingNotifications, setPendingNotifications] = useState(true);
    const [approvedNotifications, setApprovedNotifications] = useState(false);

    // Present the landing-page settings layout using only shared View components.
    return (
        <Stack gap={4} paddingInline={8} paddingBlock={2}>
            <Menu
                items={[
                    {
                        type: 'group',
                        label: 'Projects',
                        items: [
                            {
                                value: 'general',
                                label: 'General',
                                icon: 'settings',
                                content: (
                                    <Box maxWidth={640}>
                                        <Stack gap={4}>
                                            <Heading level={2}>General</Heading>
                                            <Field id="company-name" label="Company name">
                                                <Input value={company} onChange={setCompany} />
                                            </Field>
                                            <Field id="default-currency" label="Default currency">
                                                <Select
                                                    options={[
                                                        { value: 'CHF', label: 'CHF' },
                                                        { value: 'EUR', label: 'EUR' },
                                                        { value: 'USD', label: 'USD' }
                                                    ]}
                                                    value={currency}
                                                    onChange={(value) => {
                                                        if (value !== null) setCurrency(value);
                                                    }}
                                                />
                                            </Field>
                                        </Stack>
                                    </Box>
                                )
                            },
                            {
                                value: 'approvals',
                                label: 'Approvals',
                                icon: 'circle-check',
                                content: (
                                    <Box maxWidth={640}>
                                        <Stack gap={4}>
                                            <Heading level={2}>Approvals</Heading>
                                            <Field id="approval-required" label="Require project approval">
                                                <Switch value={approvalRequired} onChange={setApprovalRequired} />
                                            </Field>
                                            <Field id="approval-threshold" label={`Approval threshold (${currency})`}>
                                                <Input
                                                    type="number"
                                                    value={approvalThreshold}
                                                    onChange={setApprovalThreshold}
                                                    min={0}
                                                    step="any"
                                                    disabled={!approvalRequired}
                                                />
                                            </Field>
                                        </Stack>
                                    </Box>
                                )
                            },
                            {
                                value: 'notifications',
                                label: 'Notifications',
                                icon: 'bell',
                                content: (
                                    <Box maxWidth={640}>
                                        <Stack gap={4}>
                                            <Heading level={2}>Notifications</Heading>
                                            <Field id="pending-notifications" label="Project awaiting approval">
                                                <Switch
                                                    value={pendingNotifications}
                                                    onChange={setPendingNotifications}
                                                />
                                            </Field>
                                            <Field id="approved-notifications" label="Project approved">
                                                <Switch
                                                    value={approvedNotifications}
                                                    onChange={setApprovedNotifications}
                                                />
                                            </Field>
                                        </Stack>
                                    </Box>
                                )
                            }
                        ]
                    }
                ]}
            />
        </Stack>
    );
}
