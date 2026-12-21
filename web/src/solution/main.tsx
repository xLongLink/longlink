import Solution from './solution';
import { start } from '../browser';
import { Router } from '@xlonglink/core/router';
import { ScrollRestoration } from 'react-router';
import SolutionRoot, { HydrateFallback } from './root';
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
