import { noop } from 'es-toolkit';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { UrlStateContext } from '@/views/capabilities';

const subscribe = () => noop;

export default function ExampleUrlState({ keys, children }: { keys: readonly string[]; children: ReactNode }) {
    const location = useLocation();
    const navigate = useNavigate();

    return (
        <UrlStateContext
            value={{
                search: location.search,
                keys,
                subscribe,
                select: (key, value) => {
                    if (!keys.includes(key)) return;
                    const search = new URLSearchParams(location.search);
                    if (value === null) search.delete(key);
                    else search.set(key, value);
                    void navigate(
                        { pathname: location.pathname, search: search.toString(), hash: location.hash },
                        { preventScrollReset: true }
                    );
                }
            }}
        >
            {children}
        </UrlStateContext>
    );
}
