import { Button, Field, Heading, Input, Stack, Text } from '@xlonglink/core/ui';
import { useEffect, useState } from 'react';

import { endpoint } from '../../../editor/src/discovery';

interface FormProps {
    address?: string;
    onConnect: (origin: string, secret: string, signal: AbortSignal) => Promise<void>;
    onCancel: () => void;
}

export default function ConnectionForm({ address = 'http://127.0.0.1:8787', onConnect, onCancel }: FormProps) {
    const [error, setError] = useState('');
    const [request, setRequest] = useState<AbortController>();
    useEffect(() => () => request?.abort(), [request]);

    async function submit(form: HTMLFormElement) {
        if (request) return;
        const controller = new AbortController();
        setRequest(controller);
        setError('');
        try {
            const values = new FormData(form);
            await onConnect(endpoint(String(values.get('address'))), String(values.get('token')), controller.signal);
        } catch (cause) {
            if (controller.signal.aborted) return;
            setError(cause instanceof Error ? cause.message : 'Connection failed.');
            setRequest(undefined);
        }
    }

    return (
        <form
            className="mx-auto max-w-md"
            onSubmit={(event) => {
                event.preventDefault();
                void submit(event.currentTarget);
            }}
        >
            <Stack gap={4}>
                <Heading level={1}>Connect to a server</Heading>
                <details>
                    <summary className="cursor-pointer text-primary">
                        Install the local server on Linux or macOS
                    </summary>
                    <div className="mt-2 grid gap-2">
                        <p>Run in a terminal:</p>
                        <code className="select-all bg-muted p-2 break-all">
                            curl -fsSL https://longlink.dev/editor/install.sh | sh
                        </code>
                        <p>In a trusted project folder, run:</p>
                        <code className="select-all bg-muted p-2 break-all">~/.local/bin/longlink-ide .</code>
                        <p>
                            Keep the terminal open and paste the session token below. Anyone with the token can access
                            your files.
                        </p>
                    </div>
                </details>
                <Field label="API address" name="address" required>
                    <Input type="url" defaultValue={address} readOnly={!!request} />
                </Field>
                <Field label="Access token" name="token" required>
                    <Input type="password" autoComplete="off" readOnly={!!request} />
                </Field>
                {error && (
                    <Text role="alert" tone="destructive">
                        {error}
                    </Text>
                )}
                <Stack direction="horizontal" gap={2} justify="end">
                    <Button type="button" variant="outline" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button type="submit" disabled={!!request}>
                        {request ? 'Connecting…' : 'Connect'}
                    </Button>
                </Stack>
            </Stack>
        </form>
    );
}
