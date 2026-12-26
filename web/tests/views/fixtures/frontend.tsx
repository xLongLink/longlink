const values = new globalThis.Map<string, number>([['value', 1]]);
const image: HTMLImageElement = new globalThis.Image(12, 24);
const text: globalThis.Text = new globalThis.Text('native');
const schema = z.object({ name: z.string(), count: z.number().int().nonnegative() });
const parsed: z.infer<typeof schema> = schema.parse({ name: 'Order', count: 1 });
const count: number = parsed.count;
// @ts-expect-error Parsed fields retain their schema types.
const invalidCount: string = parsed.count;
const json: ViewJson = { items: ['Order', 1, true, null, { count: 1 }] };
const data: ViewData = json;
const binary: ViewData = new Blob(['Order']);
// @ts-expect-error Binary responses are not JSON.
const binaryJson: ViewJson = new Blob();
// @ts-expect-error JSON responses cannot contain undefined values.
const undefinedJson: ViewJson = { value: undefined };
// @ts-expect-error View responses cannot contain arbitrary runtime objects.
const invalidData: ViewData = new Date();
// @ts-expect-error View responses cannot contain undefined values.
const undefinedData: ViewData = { value: undefined };
const chartRows = [{ month: 'January', total: 12 }];
function ConfirmationExample() {
    const confirm = useConfirm();
    return (
        <Button
            onClick={() =>
                confirm({ title: 'Delete order?', actionLabel: 'Delete', onAction: async () => values.clear() })
            }
        >
            Delete
        </Button>
    );
}
const empty = <Empty title="No data" icon="folder-code" />;
// @ts-expect-error Empty icons use the packaged icon catalog, not network images.
const emptyImage = <Empty title="No data" icon="/images/empty.png" />;
const chart = <LineChart data={chartRows} xKey="month" series={[{ key: 'total' }]} />;
// @ts-expect-error Chart keys retain inferred row properties through lazy bindings.
const chartKey = <LineChart data={chartRows} xKey="missing" series={[{ key: 'total' }]} />;
// @ts-expect-error Chart series require numeric row properties.
const chartSeries = <LineChart data={chartRows} xKey="month" series={[{ key: 'month' }]} />;
const valid = (
    <>
        <Menu items={[{ value: 'orders', label: 'Orders', content: <Link href="/orders">Open orders</Link> }]} />
        <Dropdown trigger="Account" items={[{ type: 'link', label: 'Settings', href: '/settings' }]} />
        <Text tone="muted">
            {values.get('value')}
            {text.data}
        </Text>
        <Image src="/api/photo" alt="Photo" ratio={2} fit="contain" maxHeight={256} hideOnError />
        <Logo src={null} alt="Supplier" />
        <Logo src="/api/logo" darkSrc="/api/logo-dark" alt="Supplier" variant="detail" />
        <Map
            center={[0, 20]}
            zoom={2}
            ref={(map) => {
                map?.getZoom();
            }}
        />
        <FileViewer src="/api/file" title="File" />
        <Stack as="main" container="5xl">
            <Stack direction="horizontal" adaptive>
                <Heading level={1}>Overview</Heading>
            </Stack>
            <Grid columns={3}>
                <Box overflow="clip" />
            </Grid>
        </Stack>
        <Timestamp value="2026-01-01" />
        <Button size="icon" aria-label="Status">
            <Icon icon="egg-crack" size="xl" />
        </Button>
        <Badge variant="info">Pending</Badge>
        <Icon icon="credit-card" size="lg" tile="soft" tone="primary" />
        <Icon icon="credit-card" size="lg" tile="solid" tone="secondary" />
        <Icon icon="credit-card" tile="soft" tone="warning" />
        <Icon icon="check" tile="solid" tone="success" />
        <Icon icon="info" tone="muted" />
        <Icon icon="info" tone="default" />
        <Icon icon="trash" tone="destructive" />
    </>
);

// @ts-expect-error Container widths use the Core presets.
const invalidContainer = <Stack container="1000px" />;

// @ts-expect-error Icon tones use the supported color palette.
const iconTone = <Icon icon="info" tone="brand" />;

// @ts-expect-error Icon colors use tone, not the removed variant prop.
const iconVariant = <Icon icon="info" variant="warning" />;

// @ts-expect-error Table styling is prop driven.
const tableStyle = <Table className="hidden" />;

// @ts-expect-error Table content uses children, not raw HTML.
const tableHtml = <TableCell dangerouslySetInnerHTML={{ __html: '<script />' }} />;

// @ts-expect-error Accessible image descriptions are required.
const missingAlt = <Image src="/api/photo" />;
// @ts-expect-error View styling is prop driven.
const imageStyle = <Image src="/api/photo" alt="" className="hidden" />;
// @ts-expect-error Alternate network sources are not supported.
const imageSource = <Image src="/api/photo" alt="" srcSet="/elsewhere" />;
// @ts-expect-error Logo dimensions are fixed.
const logoWidth = <Logo src="/api/logo" alt="Supplier" width={64} />;
// @ts-expect-error Logo dimensions are fixed.
const logoHeight = <Logo alt="Supplier" height={64} />;
// @ts-expect-error Accessible logo descriptions are required.
const logoAlt = <Logo />;
// @ts-expect-error Logo styling is fixed.
const logoStyle = <Logo alt="Supplier" style={{ width: 64 }} />;
// @ts-expect-error Logo variants use fixed supported sizes.
const logoVariant = <Logo alt="Supplier" variant="large" />;
// @ts-expect-error Map centers must be coordinates.
const mapCenter = <Map center="wrong" />;
// @ts-expect-error Map zoom must be numeric.
const mapZoom = <Map zoom="wrong" />;
// @ts-expect-error View styling is prop driven.
const mapClass = <Map className="hidden" />;
// @ts-expect-error View styling is prop driven.
const mapStyle = <Map style={{ display: 'none' }} />;
// @ts-expect-error Map appearance belongs to the View runtime.
const mapTheme = <Map theme="dark" />;
// @ts-expect-error Text sizes must use the supported scale.
const textSize = <Text size="wrong" />;
// @ts-expect-error FileViewer requires an accessible title.
const fileTitle = <FileViewer src="/api/file" />;
// @ts-expect-error Timestamps cannot render arbitrary objects.
const timestampValue = <Timestamp value={{ invalid: true }} />;

export {
    ConfirmationExample,
    empty,
    emptyImage,
    image,
    count,
    invalidCount,
    json,
    data,
    binary,
    binaryJson,
    undefinedJson,
    invalidData,
    undefinedData,
    chart,
    chartKey,
    chartSeries,
    valid,
    invalidContainer,
    iconTone,
    iconVariant,
    tableStyle,
    tableHtml,
    missingAlt,
    imageStyle,
    imageSource,
    logoWidth,
    logoHeight,
    logoAlt,
    logoStyle,
    logoVariant,
    mapCenter,
    mapZoom,
    mapClass,
    mapStyle,
    mapTheme,
    textSize,
    fileTitle,
    timestampValue
};
