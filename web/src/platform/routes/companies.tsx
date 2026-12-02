import { replace, type ClientLoaderFunctionArgs } from 'react-router';

export function clientLoader({ request }: ClientLoaderFunctionArgs) {
    throw replace(`/explore/companies/${new URL(request.url).search}`);
}
