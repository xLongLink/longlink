import { useState } from 'react';
import ViewLayout from './view-layout';
import { Link } from '@/components/ui/link';
import { Stack, Dialog } from '@xlonglink/core/ui';

/** Documents Link in LongLink Views. */
export default function LinkPage() {
    // Render this component's authored examples in the shared documentation layout.
    return <ViewLayout name="Link" example={{ title: 'Link', preview: <LinkExample /> }} />;
}

/** Demonstrates navigation and a link-styled dialog action. */
function LinkExample() {
    const [isOpen, setIsOpen] = useState(false);

    // Keep navigation separate from the action that opens the dialog.
    return (
        <Stack gap={0}>
            <Link href="/docs/sdk/views">Docs</Link>
            <Link onClick={() => setIsOpen(true)}>Document details</Link>
            <Dialog title="Document details" open={isOpen} onOpenChange={setIsOpen}>
                <span>Document details opened without navigation.</span>
            </Dialog>
        </Stack>
    );
}
