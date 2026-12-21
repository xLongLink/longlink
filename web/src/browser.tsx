import { createRoot, hydrateRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router';

export function start(routes: RouteObject[]) {
    const root = document.querySelector<HTMLElement>('#root');
    if (!root) throw new Error('Missing application root');
    const router = createBrowserRouter(routes);
    const app = <RouterProvider router={router} />;
    if (!root.hasChildNodes()) {
        document.querySelector('title')?.remove();
        createRoot(root).render(app);
        return;
    }
    hydrateWhenReady(router, app);
}

function hydrateWhenReady(router: ReturnType<typeof createBrowserRouter>, app: React.ReactNode) {
    function hydrate() {
        hydrateRoot(
            document,
            <html lang="en" suppressHydrationWarning>
                <head />
                <body>
                    <div id="root">{app}</div>
                </body>
            </html>
        );
    }
    if (router.state.initialized) return hydrate();
    const unsubscribe = router.subscribe(({ initialized }) => {
        if (!initialized) return;
        unsubscribe();
        hydrate();
    });
}
