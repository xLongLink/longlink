import { useQueryErrorResetBoundary } from '@tanstack/react-query';
import { Box } from '@xlonglink/core/ui/box';
import { Button } from '@xlonglink/core/ui/button';
import { Spinner } from '@xlonglink/core/ui/spinner';
import { Stack } from '@xlonglink/core/ui/stack';
import { lazy, type ReactNode, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

class FamilyLoadError extends Error {
    public override name = 'FamilyLoadError';
}

type Charts = typeof import('./charts');

function lazyChart<K extends keyof Charts>(name: K) {
    const chart = lazy(async () => {
        try {
            const charts = await import('./charts');
            return { default: charts[name] };
        } catch (cause) {
            throw new FamilyLoadError('Unable to load charts', { cause });
        }
    });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- React.lazy erases generic row inference for the selected export.
    return chart as unknown as Charts[K];
}

function lazyMap<K extends keyof typeof import('./maps')>(name: K) {
    return lazy(async () => {
        try {
            const maps = await import('./maps');
            return { default: maps[name] };
        } catch (cause) {
            throw new FamilyLoadError('Unable to load maps', { cause });
        }
    });
}

export const MapGeoJSON: typeof import('./maps').MapGeoJSON = lazyMap('MapGeoJSON');
export const MapControls: typeof import('./maps').MapControls = lazyMap('MapControls');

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

export const AreaChart: typeof import('./charts').AreaChart = withFamily('chart', lazyChart('AreaChart'));
export const BarChart: typeof import('./charts').BarChart = withFamily('chart', lazyChart('BarChart'));
export const LineChart: typeof import('./charts').LineChart = withFamily('chart', lazyChart('LineChart'));
export const PieChart: typeof import('./charts').PieChart = withFamily('chart', lazyChart('PieChart'));
export const RadarChart: typeof import('./charts').RadarChart = withFamily('chart', lazyChart('RadarChart'));
export const RadialBarChart: typeof import('./charts').RadialBarChart = withFamily(
    'chart',
    lazyChart('RadialBarChart')
);
export const Sankey: typeof import('./charts').Sankey = withFamily('chart', lazyChart('Sankey'));
export const ChartLegend: typeof import('./charts').ChartLegend = withFamily('chart', lazyChart('ChartLegend'));

const ViewMap: typeof import('./maps').Map = withFamily('map', lazyMap('Map'));
export { ViewMap as Map };
export const StreetMap: typeof import('./maps').StreetMap = withFamily('map', lazyMap('StreetMap'));
export const MarkerMap: typeof import('./maps').MarkerMap = withFamily('map', lazyMap('MarkerMap'));
export const RouteMap: typeof import('./maps').RouteMap = withFamily('map', lazyMap('RouteMap'));
export const ClusterMap: typeof import('./maps').ClusterMap = withFamily('map', lazyMap('ClusterMap'));
export const ArcMap: typeof import('./maps').ArcMap = withFamily('map', lazyMap('ArcMap'));
