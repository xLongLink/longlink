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
    } catch (error) {
        throw new FamilyLoadError('Unable to load charts', { cause: error });
    }
}

async function loadMaps() {
    try {
        return await import('./maps');
    } catch (error) {
        throw new FamilyLoadError('Unable to load maps', { cause: error });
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

function withFamily<P extends object>(name: 'chart' | 'map', Component: (props: P) => ReactNode) {
    return function FamilyComponent(props: P) {
        return (
            <Family name={name}>
                <Component {...props} />
            </Family>
        );
    };
}

export const AreaChart: typeof import('./charts').AreaChart = withFamily('chart', LazyAreaChart);
export const BarChart: typeof import('./charts').BarChart = withFamily('chart', LazyBarChart);
export const LineChart: typeof import('./charts').LineChart = withFamily('chart', LazyLineChart);
export const PieChart: typeof import('./charts').PieChart = withFamily('chart', LazyPieChart);
export const RadarChart: typeof import('./charts').RadarChart = withFamily('chart', LazyRadarChart);
export const RadialBarChart: typeof import('./charts').RadialBarChart = withFamily('chart', LazyRadialBarChart);
export const Sankey: typeof import('./charts').Sankey = withFamily('chart', LazySankey);
export const ChartLegend: typeof import('./charts').ChartLegend = withFamily('chart', LazyChartLegend);
const ViewMap: typeof import('./maps').Map = withFamily('map', LazyMap);
export { ViewMap as Map };
export const StreetMap: typeof import('./maps').StreetMap = withFamily('map', LazyStreetMap);
export const MarkerMap: typeof import('./maps').MarkerMap = withFamily('map', LazyMarkerMap);
export const RouteMap: typeof import('./maps').RouteMap = withFamily('map', LazyRouteMap);
export const ClusterMap: typeof import('./maps').ClusterMap = withFamily('map', LazyClusterMap);
export const ArcMap: typeof import('./maps').ArcMap = withFamily('map', LazyArcMap);
