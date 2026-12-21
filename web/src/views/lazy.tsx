import { Box } from '@xlonglink/core/ui/box';
import { Stack } from '@xlonglink/core/ui/stack';
import { Button } from '@xlonglink/core/ui/button';
import { Spinner } from '@xlonglink/core/ui/spinner';
import { ErrorBoundary } from 'react-error-boundary';
import { lazy, Suspense, type ReactNode } from 'react';
import { useQueryErrorResetBoundary } from '@tanstack/react-query';

class FamilyLoadError extends Error {}

async function loadCharts() {
    try {
        return await import('./charts');
    } catch (cause) {
        throw new FamilyLoadError('Unable to load charts', { cause });
    }
}

async function loadMaps() {
    try {
        return await import('./maps');
    } catch (cause) {
        throw new FamilyLoadError('Unable to load maps', { cause });
    }
}

type Charts = typeof import('./charts');

function lazyChart<K extends keyof Charts>(name: K) {
    const chart = lazy(async () => ({ default: (await loadCharts())[name] }));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- React.lazy erases generic row inference for the selected export.
    return chart as unknown as Charts[K];
}

const LazyAreaChart = lazyChart('AreaChart');
const LazyBarChart = lazyChart('BarChart');
const LazyLineChart = lazyChart('LineChart');
const LazyPieChart = lazyChart('PieChart');
const LazyRadarChart = lazyChart('RadarChart');
const LazyRadialBarChart = lazyChart('RadialBarChart');
const LazySankey = lazyChart('Sankey');
const LazyChartLegend = lazyChart('ChartLegend');
const LazyMap = lazy(async () => ({ default: (await loadMaps()).Map }));
export const MapGeoJSON: typeof import('./maps').MapGeoJSON = lazy(async () => ({
    default: (await loadMaps()).MapGeoJSON
}));
export const MapControls: typeof import('./maps').MapControls = lazy(async () => ({
    default: (await loadMaps()).MapControls
}));
const LazyStreetMap = lazy(async () => ({ default: (await loadMaps()).StreetMap }));
const LazyMarkerMap = lazy(async () => ({ default: (await loadMaps()).MarkerMap }));
const LazyRouteMap = lazy(async () => ({ default: (await loadMaps()).RouteMap }));
const LazyClusterMap = lazy(async () => ({ default: (await loadMaps()).ClusterMap }));
const LazyArcMap = lazy(async () => ({ default: (await loadMaps()).ArcMap }));

function Family({ children, name }: { children: ReactNode; name: 'chart' | 'map' }) {
    const { reset } = useQueryErrorResetBoundary();

    return (
        <ErrorBoundary
            onReset={reset}
            fallbackRender={({ error, resetErrorBoundary }) => (
                <Stack role="alert" align="start" gap={2}>
                    <p>Unable to load {name}</p>
                    {error instanceof FamilyLoadError ? (
                        <p>Reload the View to try again.</p>
                    ) : (
                        <Button type="button" size="sm" variant="outline" onClick={resetErrorBoundary}>
                            Retry
                        </Button>
                    )}
                </Stack>
            )}
        >
            <Suspense
                fallback={
                    <Box minHeight="4rem" align="center" justify="center" role="status">
                        <Spinner label={`Loading ${name}`} />
                    </Box>
                }
            >
                {children}
            </Suspense>
        </ErrorBoundary>
    );
}

export const AreaChart: typeof import('./charts').AreaChart = (props) => (
    <Family name="chart">
        <LazyAreaChart {...props} />
    </Family>
);
export const BarChart: typeof import('./charts').BarChart = (props) => (
    <Family name="chart">
        <LazyBarChart {...props} />
    </Family>
);
export const LineChart: typeof import('./charts').LineChart = (props) => (
    <Family name="chart">
        <LazyLineChart {...props} />
    </Family>
);
export const PieChart: typeof import('./charts').PieChart = (props) => (
    <Family name="chart">
        <LazyPieChart {...props} />
    </Family>
);
export const RadarChart: typeof import('./charts').RadarChart = (props) => (
    <Family name="chart">
        <LazyRadarChart {...props} />
    </Family>
);
export const RadialBarChart: typeof import('./charts').RadialBarChart = (props) => (
    <Family name="chart">
        <LazyRadialBarChart {...props} />
    </Family>
);
export const Sankey: typeof import('./charts').Sankey = (props) => (
    <Family name="chart">
        <LazySankey {...props} />
    </Family>
);
export const ChartLegend: typeof import('./charts').ChartLegend = (props) => (
    <Family name="chart">
        <LazyChartLegend {...props} />
    </Family>
);
const ViewMap: typeof import('./maps').Map = (props) => (
    <Family name="map">
        <LazyMap {...props} />
    </Family>
);
export { ViewMap as Map };
export const StreetMap: typeof import('./maps').StreetMap = (props) => (
    <Family name="map">
        <LazyStreetMap {...props} />
    </Family>
);
export const MarkerMap: typeof import('./maps').MarkerMap = (props) => (
    <Family name="map">
        <LazyMarkerMap {...props} />
    </Family>
);
export const RouteMap: typeof import('./maps').RouteMap = (props) => (
    <Family name="map">
        <LazyRouteMap {...props} />
    </Family>
);
export const ClusterMap: typeof import('./maps').ClusterMap = (props) => (
    <Family name="map">
        <LazyClusterMap {...props} />
    </Family>
);
export const ArcMap: typeof import('./maps').ArcMap = (props) => (
    <Family name="map">
        <LazyArcMap {...props} />
    </Family>
);
