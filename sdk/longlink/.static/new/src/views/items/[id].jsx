const items = [
    {
        id: 'office-chair',
        icon: 'armchair',
        title: 'Office chair',
        description: 'An adjustable office chair with lumbar support for the shared workspace.',
        category: 'Furniture',
        status: 'Available',
        location: 'First floor',
        activity: 'Inspected and returned to storage on 27 November 2026.'
    },
    {
        id: 'desk-lamp',
        icon: 'lamp-desk',
        title: 'Desk lamp',
        description: 'A dimmable desk lamp with an adjustable arm for focused work.',
        category: 'Lighting',
        status: 'In use',
        location: 'Meeting room',
        activity: 'Assigned to the meeting room on 28 November 2026.'
    },
    {
        id: 'standing-desk',
        icon: 'table',
        title: 'Standing desk',
        description: 'A height-adjustable desk with space for two monitors.',
        category: 'Furniture',
        status: 'Available',
        location: 'Second floor',
        activity: 'Assembled and checked on 30 November 2026.'
    }
];

/** Shows an item's overview, inventory details, and latest activity. */
export default function Item({ params }) {
    const item = items.find((item) => item.id === params.id);
    if (!item) {
        return (
            <Stack gap={4} paddingInline={8} paddingBlock={2}>
                <Link href="/items">Items</Link>
                <Heading level={1}>Item not found</Heading>
            </Stack>
        );
    }

    return (
        <Box justify="center" paddingInline={6} paddingBlock={6}>
            <Box width="100%" maxWidth={984}>
                <Stack gap={8}>
                    <Stack align="start">
                        <Link href="/items">
                            <Icon icon="arrow-left" size="sm" />
                            Items
                        </Link>
                    </Stack>
                    <Stack direction="horizontal" align="center" gap={5}>
                        <Box width={72} minWidth={72} height={72} center background="muted">
                            <Icon icon={item.icon} size="lg" />
                        </Box>
                        <Stack gap={1}>
                            <Heading level={1}>{item.title}</Heading>
                            <Text size="sm" tone="muted">
                                {item.category} · {item.status}
                            </Text>
                        </Stack>
                    </Stack>
                    <Grid columns={3} gap={8} align="start">
                        <GridItem columns={2}>
                            <Tabs
                                id="section"
                                variant="line"
                                items={[
                                    { value: 'overview', label: 'Overview', content: <Text>{item.description}</Text> },
                                    {
                                        value: 'details',
                                        label: 'Details',
                                        content: (
                                            <Stack gap={2}>
                                                <Text>Category: {item.category}</Text>
                                                <Text>Status: {item.status}</Text>
                                                <Text>Location: {item.location}</Text>
                                            </Stack>
                                        )
                                    },
                                    { value: 'activity', label: 'Activity', content: <Text>{item.activity}</Text> }
                                ]}
                            />
                        </GridItem>
                        <Stack gap={5}>
                            {[
                                { icon: 'folder', label: 'Category', value: item.category },
                                { icon: 'circle-check', label: 'Status', value: item.status },
                                { icon: 'map-pin', label: 'Location', value: item.location },
                                { icon: 'hash', label: 'Item ID', value: item.id }
                            ].map((detail) => (
                                <Stack key={detail.label} direction="horizontal" align="center" gap={3}>
                                    <Box width={32} minWidth={32} height={32} center background="muted">
                                        <Icon icon={detail.icon} size="sm" />
                                    </Box>
                                    <Stack gap={0}>
                                        <Text size="xs" tone="muted">
                                            {detail.label}
                                        </Text>
                                        <Text size="sm">{detail.value}</Text>
                                    </Stack>
                                </Stack>
                            ))}
                        </Stack>
                    </Grid>
                </Stack>
            </Box>
        </Box>
    );
}
