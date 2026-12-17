import ViewLayout from './view-layout';
import { Map as ViewMap, Box } from '@xlonglink/core/views';

/** Documents the shared map container with a world overview. */
export default function MapPage() {
    return (
        <ViewLayout
            name="Map"
            example={{
                title: 'World map',
                preview: <WorldMapExample />,
                code: `export default function Example() {
  return (
    <Box width="100%" height={320}>
      <Map center={[0, 20]} zoom={0} projection={{ type: 'globe' }} />
    </Box>
  );
}`
            }}
        />
    );
}

/** Shows the world without layers or controls obscuring the base map. */
function WorldMapExample() {
    return (
        <Box width="100%" height={320}>
            <ViewMap center={[0, 20]} zoom={0} projection={{ type: 'globe' }} />
        </Box>
    );
}
