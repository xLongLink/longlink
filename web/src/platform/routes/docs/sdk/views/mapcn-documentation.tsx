import ViewLayout from './view-layout';
import { SwitzerlandExample } from './switzerland-example';

/** Documents native mapcn composition with a local Switzerland boundary. */
export default function MapcnDocumentation({ name }: { name: 'MapGeoJSON' | 'MapControls' }) {
    return (
        <ViewLayout
            name={name}
            example={{ title: 'Swiss cantons', preview: <SwitzerlandExample showControls={name === 'MapControls'} /> }}
        />
    );
}
