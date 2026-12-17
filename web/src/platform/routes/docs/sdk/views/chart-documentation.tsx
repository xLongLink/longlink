import ViewLayout from './view-layout';
import { ChartExample, type ChartName } from './chart-example';

/** Documents the owned chart APIs and Box-controlled sizing from the SDK catalog. */
export default function ChartDocumentation({ name }: { name: ChartName }) {
    return (
        <ViewLayout
            name={name}
            relatedComponents={name === 'Sankey' ? [] : ['ChartLegend']}
            example={{ title: name, preview: <ChartExample name={name} /> }}
        />
    );
}
