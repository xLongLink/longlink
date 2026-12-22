import {
    Badge,
    Button,
    Empty,
    Heading,
    Separator,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableRow,
    Text
} from '@xlonglink/core/ui';
import { startCase } from 'es-toolkit/compat';

import { ApiBoundary } from '@/components/api';
import { api } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import { useAction } from '@/platform/hooks/use-action';

type Registration = 'disabled' | 'restricted' | 'available';

function registrationStatus(enabled: boolean, canManage: boolean): Registration {
    if (!enabled) return 'disabled';
    return canManage ? 'available' : 'restricted';
}

function PaymentStatus({ registration, base }: { registration: Registration; base: string }) {
    if (registration === 'disabled') {
        return (
            <Text as="p" tone="muted">
                Card registration is not enabled on this deployment.
            </Text>
        );
    }
    if (registration === 'available') {
        return (
            <ApiBoundary fallback={<Text tone="muted">Loading registered cards…</Text>}>
                <RegisteredCards base={base} />
            </ApiBoundary>
        );
    }

    return (
        <Text as="p" tone="muted">
            An organization owner can view and register cards.
        </Text>
    );
}

/** Owns card registration and saved-card reads only while Payment Methods is active. */
export default function PaymentMethods({ base, canManage }: { base: string; canManage: boolean }) {
    const [usage] = useApi(`${base}/usage`, schemas.zOrganizationUsage);
    const registration = registrationStatus(usage.stripe_enabled, canManage);

    const { isPending: pending, run } = useAction();

    /** Opens owner-authorized Stripe card registration without an immediate payment. */
    function registerCard() {
        run(async () => {
            const response = await api.post(`${base}/cards/checkout`).json(schemas.zPaymentRedirect);

            // Redirect only after validating the API's hosted URL.
            window.location.assign(response.url);
        });
    }

    return (
        <Stack gap={0}>
            <Stack gap={4}>
                <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                    <Heading level={2}>Payment Methods</Heading>
                    {registration === 'available' && (
                        <Button size="sm" disabled={pending} aria-busy={pending || undefined} onClick={registerCard}>
                            Add card
                        </Button>
                    )}
                </Stack>
                <Separator />
            </Stack>
            <PaymentStatus registration={registration} base={base} />
        </Stack>
    );
}

/** Shows masked Stripe card details without storing payment metadata in LongLink. */
function RegisteredCards({ base }: { base: string }) {
    const [cards] = useApi(`${base}/cards`, schemas.zPaymentCard.array());

    return (
        <Table wrap>
            <TableBody>
                {cards.map((row) => (
                    <TableRow key={row.id}>
                        <TableCell>
                            {startCase(row.brand)} •••• {row.last4}
                        </TableCell>
                        <TableCell>{`${String(row.exp_month).padStart(2, '0')}/${row.exp_year}`}</TableCell>
                        <TableCell>{row.is_default ? <Badge variant="secondary">Default</Badge> : null}</TableCell>
                    </TableRow>
                ))}
                {cards.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={3} align="center">
                            <Empty title="No data" />
                        </TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
}
