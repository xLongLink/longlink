import { useState } from 'react';
import ViewLayout from './view-layout';
import { Field, Input, Stack, Button, Dialog } from '@xlonglink/core/ui';

/** Shows the same owned dialog API in centered and fullscreen layouts. */
function DialogExample({ size }: { size: 'md' | 'full' }) {
    const [open, setOpen] = useState(false);

    return (
        <Dialog
            open={open}
            onOpenChange={setOpen}
            title="Order details"
            description="Review this order before continuing."
            size={size}
            trigger={<Button variant="outline">{size === 'full' ? 'Open fullscreen' : 'Open dialog'}</Button>}
            footer={
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                    Done
                </Button>
            }
        >
            <Field name="reference" label="Reference">
                <Input defaultValue="PO-871" />
            </Field>
        </Dialog>
    );
}

/** Documents caller-owned state with internal modal layout and focus management. */
export default function DialogPage() {
    return (
        <ViewLayout
            name="Dialog"
            example={{
                title: 'Dialog',
                preview: (
                    <Stack direction="horizontal" wrap="wrap" gap={2}>
                        <DialogExample size="md" />
                        <DialogExample size="full" />
                    </Stack>
                )
            }}
        />
    );
}
