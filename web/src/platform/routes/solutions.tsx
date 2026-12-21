import { Page } from '@/components/ui/page';
import { sketchCardClass } from '@/platform/components/sketch-cards';

export default function Solutions() {
    return (
        <Page title="Solutions | LongLink" description="New solutions are coming soon to LongLink.">
            <main className="mx-auto flex w-full max-w-(--page-width) flex-col gap-10 pt-24 pb-16 sm:pt-32 sm:pb-24">
                <h1 className="text-center font-handwritten text-6xl leading-none font-bold sm:text-7xl">Solutions</h1>
                <div className="grid gap-5 lg:grid-cols-3">
                    {[1, 2, 3].map((slot) => (
                        <p
                            key={slot}
                            className={`${sketchCardClass} grid min-h-44 place-items-center font-handwritten text-4xl text-white/70 lg:min-h-72`}
                        >
                            Coming soon
                        </p>
                    ))}
                </div>
            </main>
        </Page>
    );
}
