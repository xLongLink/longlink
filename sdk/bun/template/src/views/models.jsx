/* global AreaChart, Badge, Box, Button, ButtonGroup, Card, ChartLegend, Empty, Grid, Icon, Item, MapGeoJSON, PieChart, Stack, useApi, useEffect, useState */

const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const usageSeries = [
    { key: 'claude', label: 'Claude' },
    { key: 'gpt', label: 'GPT' },
    { key: 'gemini', label: 'Gemini' }
];

/** Keeps the map camera and country ranking in sync. */
function Countries({ countries, summary }) {
    const [geography] = useApi('/assets/world.json');
    const [countryId, setCountryId] = useState();
    const [countryMap, setCountryMap] = useState(null);
    const countryIndex = Math.max(
        0,
        countries.findIndex((country) => country.id === countryId)
    );
    const selectedCountry = countries[countryIndex];

    useEffect(() => {
        if (!countryMap) return;
        countryMap.easeTo({
            center: selectedCountry?.center ?? [0, 20],
            zoom: selectedCountry?.zoom ?? 1.5,
            duration: globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300
        });
        return () => {
            countryMap.stop();
        };
    }, [countryMap, selectedCountry]);

    return (
        <Card padding="none">
            <Stack padding={4} gap={4}>
                <Stack direction="horizontal" justify="between" align="center" wrap="wrap">
                    <Stack gap={0}>
                        <h2 className="text-base leading-snug font-medium">Top countries this month</h2>
                        <Text size="sm" tone="muted">
                            Share of messages
                        </Text>
                    </Stack>
                    <Stack direction="horizontal" align="center" gap={2}>
                        <span className="text-xs text-muted-foreground tabular-nums">
                            {countries.length > 0 ? countryIndex + 1 : 0} / {countries.length}
                        </span>
                        <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Previous country"
                            disabled={countries.length === 0}
                            onClick={() =>
                                setCountryId(countries[(countryIndex + countries.length - 1) % countries.length]?.id)
                            }
                        >
                            <Icon icon="chevron-left" size="sm" />
                        </Button>
                        <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Next country"
                            disabled={countries.length === 0}
                            onClick={() => setCountryId(countries[(countryIndex + 1) % countries.length]?.id)}
                        >
                            <Icon icon="chevron-right" size="sm" />
                        </Button>
                    </Stack>
                </Stack>
                <Grid columns={2} gap={4}>
                    <Stack gap={2}>
                        {countries.length > 0 ? (
                            countries.map((country) => (
                                <Button
                                    key={country.id}
                                    type="button"
                                    size="lg"
                                    variant={selectedCountry?.id === country.id ? 'secondary' : 'ghost'}
                                    aria-pressed={selectedCountry?.id === country.id}
                                    onPointerEnter={() => setCountryId(country.id)}
                                    onFocus={() => setCountryId(country.id)}
                                    onClick={() => setCountryId(country.id)}
                                >
                                    <span className="flex w-full min-w-0 items-center gap-3">
                                        <span className="text-xl" aria-hidden="true">
                                            {country.flag}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-left">{country.name}</span>
                                        <span className="text-xs text-muted-foreground tabular-nums">
                                            {country.share}%
                                        </span>
                                    </span>
                                </Button>
                            ))
                        ) : (
                            <Empty title="No countries" />
                        )}
                        <Text size="xs" tone="muted">
                            {summary.countries} countries · {compactNumber.format(summary.messages)} messages
                        </Text>
                    </Stack>
                    <Stack gap={2}>
                        <Box height={232}>
                            <Map
                                aria-label="Community messages by country"
                                ref={setCountryMap}
                                blank
                                center={selectedCountry?.center ?? [0, 20]}
                                zoom={selectedCountry?.zoom ?? 1.5}
                            >
                                <MapGeoJSON
                                    data={geography}
                                    fillPaint={{
                                        'fill-opacity': [
                                            'case',
                                            ['==', ['to-string', ['id']], selectedCountry?.id ?? ''],
                                            1,
                                            0.35
                                        ]
                                    }}
                                    interactive={countries.length > 0}
                                    onClick={({ feature }) => {
                                        const country = countries.find((entry) => entry.id === String(feature.id));
                                        if (country) setCountryId(country.id);
                                    }}
                                />
                            </Map>
                        </Box>
                        {selectedCountry && (
                            <Stack gap={1} align="start">
                                <span className="text-sm font-medium">
                                    {selectedCountry.flag} #{countryIndex + 1} {selectedCountry.name}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                    {compactNumber.format(selectedCountry.messages)} messages ·{' '}
                                    {selectedCountry.people.toLocaleString()} people
                                </span>
                                <Badge variant="info-light">Most used: {selectedCountry.model}</Badge>
                            </Stack>
                        )}
                    </Stack>
                </Grid>
            </Stack>
        </Card>
    );
}

/** Displays model usage, geographic reach, and provider shares. */
export default function Models() {
    const [analytics] = useApi('/assets/analytics.json');
    const [period, setPeriod] = useState('30');
    const usage = analytics.usage.slice(-Number(period));
    const latest = usage.at(-1);
    const providerCount = analytics.providers.reduce((sum, provider) => sum + (provider.providerCount ?? 1), 0);
    const topShare = analytics.providers
        .toSorted((left, right) => right.value - left.value)
        .slice(0, 3)
        .reduce((sum, provider) => sum + provider.value, 0);

    return (
        <Stack align="center" padding={4}>
            <Box width="100%" maxWidth={1280}>
                <Stack gap={2}>
                    <Grid columns={4} gap={2}>
                        {analytics.metrics.map((metric) => {
                            const changeVariant = metric.change.startsWith('-') ? 'destructive-light' : 'success-light';
                            return (
                                <Card key={metric.label} size="sm" padding="none">
                                    <Stack gap={3}>
                                        <Stack direction="horizontal" align="center" gap={3} padding={3}>
                                            <Icon icon={metric.icon} size="lg" tile="soft" tone="primary" />
                                            <Stack gap={1}>
                                                <Text size="sm" tone="muted">
                                                    {metric.label}
                                                </Text>
                                                <Stack direction="horizontal" align="center" wrap="wrap" gap={2}>
                                                    <Text size="xl" weight="medium" tabularNums>
                                                        {metric.value}
                                                    </Text>
                                                    <Badge variant={changeVariant}>{metric.change}</Badge>
                                                </Stack>
                                            </Stack>
                                        </Stack>
                                        <Box height={96}>
                                            <AreaChart
                                                aria-label={`${metric.label} trend`}
                                                data={metric.trend.map((value, point) => ({ point, value }))}
                                                xKey="point"
                                                series={[{ key: 'value', label: metric.label }]}
                                                curve="linear"
                                                fill="gradient"
                                            />
                                        </Box>
                                    </Stack>
                                </Card>
                            );
                        })}
                    </Grid>
                    <Grid columns={3} gap={2}>
                        <Item columns={2}>
                            <Countries countries={analytics.countries} summary={analytics.geographySummary} />
                        </Item>
                        <Card
                            title="Provider share"
                            action={<Badge variant="secondary">{providerCount} providers</Badge>}
                            footer={<Text>{topShare.toFixed(1)}% from the top 3 providers</Text>}
                        >
                            <Box height="100%" align="center" justify="center">
                                <Box width="100%">
                                    <Grid columns={2} align="center" gap={4}>
                                        <Box height={192}>
                                            <PieChart
                                                data={analytics.providers}
                                                nameKey="name"
                                                valueKey="value"
                                                tooltip
                                                aria-label="Provider shares"
                                                center={
                                                    <Stack align="center" gap={0}>
                                                        <Text size="2xl" weight="medium" tabularNums>
                                                            {compactNumber.format(analytics.geographySummary.messages)}
                                                        </Text>
                                                        <Text size="xs" tone="muted">
                                                            Messages
                                                        </Text>
                                                    </Stack>
                                                }
                                            />
                                        </Box>
                                        <ChartLegend
                                            data={analytics.providers}
                                            nameKey="name"
                                            valueKey="value"
                                            formatValue={(value) => `${value.toFixed(1)}%`}
                                            orientation="vertical"
                                        />
                                    </Grid>
                                </Box>
                            </Box>
                        </Card>
                    </Grid>
                    <Card
                        title="Model usage"
                        action={
                            <ButtonGroup aria-label="Usage period">
                                {[7, 30].map((days) => (
                                    <Button
                                        key={days}
                                        type="button"
                                        size="sm"
                                        variant={period === String(days) ? 'secondary' : 'ghost'}
                                        aria-pressed={period === String(days)}
                                        onClick={() => setPeriod(String(days))}
                                    >
                                        Last {days} days
                                    </Button>
                                ))}
                            </ButtonGroup>
                        }
                        footer={
                            <ChartLegend
                                data={usageSeries.map(({ key, label }) => ({ label, value: latest?.[key] ?? 0 }))}
                                nameKey="label"
                                valueKey="value"
                                formatValue={(value) => (latest ? compactNumber.format(value) : '—')}
                            />
                        }
                    >
                        <Box height={320}>
                            <AreaChart
                                data={usage}
                                xKey="date"
                                series={usageSeries}
                                axes
                                tooltip
                                fill="gradient"
                                xTickFormatter={(value) => String(value).slice(5)}
                                yTickFormatter={compactNumber.format}
                                aria-label="Model usage over time"
                            />
                        </Box>
                    </Card>
                </Stack>
            </Box>
        </Stack>
    );
}
