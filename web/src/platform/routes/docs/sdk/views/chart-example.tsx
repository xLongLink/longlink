import { Box } from '@xlonglink/core/ui';
import * as charts from '@xlonglink/core/ui';

export type ChartName =
    'AreaChart' | 'BarChart' | 'LineChart' | 'PieChart' | 'RadarChart' | 'RadialBarChart' | 'Sankey';

const data = [
    { month: 'Jan', requests: 120, responses: 90 },
    { month: 'Feb', requests: 180, responses: 140 },
    { month: 'Mar', requests: 150, responses: 130 },
    { month: 'Apr', requests: 240, responses: 190 },
    { month: 'May', requests: 210, responses: 170 }
];

const series: charts.ChartSeries<(typeof data)[number]>[] = [
    { key: 'requests', label: 'Requests' },
    { key: 'responses', label: 'Responses' }
];

function renderPlot(name: ChartName) {
    if (name === 'Sankey') {
        return (
            <charts.Sankey
                nodes={[{ name: 'Revenue' }, { name: 'Costs' }, { name: 'Profit' }]}
                links={[
                    { source: 0, target: 1, value: 60 },
                    { source: 0, target: 2, value: 40 }
                ]}
                tooltip
                aria-label="Revenue allocation"
            />
        );
    }
    if (name === 'PieChart') {
        return (
            <charts.PieChart
                data={data}
                nameKey="month"
                valueKey="requests"
                legend={false}
                tooltip
                aria-label="Monthly requests"
            />
        );
    }
    if (name === 'RadialBarChart') {
        return (
            <charts.RadialBarChart
                data={data}
                nameKey="month"
                valueKey="requests"
                max={300}
                legend={false}
                tooltip
                aria-label="Requests against a target of 300"
            />
        );
    }
    return renderSeries(name);
}
function renderSeries(name: Exclude<ChartName, 'PieChart' | 'RadialBarChart' | 'Sankey'>) {
    if (name === 'RadarChart') {
        return (
            <charts.RadarChart
                data={data}
                categoryKey="month"
                axes
                series={series}
                legend={false}
                tooltip
                aria-label="Monthly requests and responses"
            />
        );
    }
    const Chart = charts[name];
    return (
        <Chart
            data={data}
            xKey="month"
            axes
            series={series}
            legend={false}
            tooltip
            aria-label="Monthly requests and responses"
        />
    );
}

export function ChartExample({ name }: { name: ChartName }) {
    const plot = renderPlot(name);

    const chart = (
        <Box width="100%" maxWidth="100%" height={280}>
            {plot}
        </Box>
    );

    if (name === 'Sankey') return chart;

    return (
        <Box width="100%">
            <charts.Card
                footer={
                    name === 'PieChart' || name === 'RadialBarChart' ? (
                        <charts.ChartLegend data={data} nameKey="month" />
                    ) : (
                        <charts.ChartLegend series={series} />
                    )
                }
            >
                {chart}
            </charts.Card>
        </Box>
    );
}
