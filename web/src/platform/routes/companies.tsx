import { type LoaderFunctionArgs, replace } from 'react-router';

export function loader({ request }: LoaderFunctionArgs) {
    throw replace(`/explore/companies/${new URL(request.url).search}`);
}
