import { replace, type LoaderFunctionArgs } from 'react-router';

export function loader({ request }: LoaderFunctionArgs) {
    throw replace(`/explore/companies/${new URL(request.url).search}`);
}
