import ViewLayout from './view-layout';
import { MapExample, type MapName } from './map-example';

/** Documents the props-based map elements with parent-controlled sizing. */
export default function MapDocumentation({ name }: { name: MapName }) {
    return <ViewLayout name={name} example={{ title: name, preview: <MapExample name={name} /> }} />;
}
