import { useLocation } from 'react-router';

/** Exposes the actual router destination without replacing navigation. */
export function LocationProbe() {
    const location = useLocation();

    return (
        <output>
            {location.pathname}
            {location.search}
        </output>
    );
}
