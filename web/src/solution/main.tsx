import Solution from './solution';
import { start } from '../browser';
import { ScrollRestoration } from 'react-router';
import SolutionRoot, { HydrateFallback } from './root';
import '../index.css';

start([
    {
        element: (
            <>
                <SolutionRoot />
                <ScrollRestoration />
            </>
        ),
        HydrateFallback,
        children: [{ path: '*', Component: Solution }]
    }
]);
