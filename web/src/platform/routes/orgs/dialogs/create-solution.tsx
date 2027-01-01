import { useContext } from 'react';

import { ApiErrorContext } from '@/lib/errors';
import './creation';
import type { Creation } from './creation';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements {
            'x-create-solution': { key: string; model: Creation };
        }
    }
}

export default function CreateSolution(props: Omit<Creation, 'report'>) {
    const report = useContext(ApiErrorContext);
    return <x-create-solution key={props.organizationId} model={{ ...props, report }} />;
}
