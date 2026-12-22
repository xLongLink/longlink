import { Router } from '@xlonglink/core/router';
import { ScrollRestoration } from 'react-router';

import { start } from '../browser';
import SolutionRoot, { HydrateFallback } from './root';
import Solution from './solution';
import '../index.css';

start([
    {
        element: (
            <Router>
                <SolutionRoot />
                <ScrollRestoration />
            </Router>
        ),
        HydrateFallback,
        children: [{ path: '*', Component: Solution }]
    }
]);
