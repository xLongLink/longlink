import { Link } from '@/components/ui/link';
import { useApi } from '@/lib/hooks/use-api';
import { ApiBoundary } from '@/components/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import {
    Text,
    Badge,
    Empty,
    Stack,
    Table,
    Heading,
    Currency,
    TableRow,
    Separator,
    TableBody,
    TableCell,
    Timestamp
} from '@xlonglink/core/ui';

/** Keeps private invoice reads scoped to the active owner-only settings section. */
export default function Invoices({ base, canManage }: { base: string; canManage: boolean }) {
    return (
        <Stack gap={0}>
            <Stack gap={4}>
                <Heading level={2}>Invoices</Heading>
                <Separator />
            </Stack>
            {canManage ? (
                <ApiBoundary fallback={<Text tone="muted">Loading invoices…</Text>}>
                    <InvoiceTable base={base} />
                </ApiBoundary>
            ) : (
                <Text as="p" tone="muted">
                    An organization owner can view invoices.
                </Text>
            )}
        </Stack>
    );
}

/** Reads issued invoices and links directly to their Stripe-hosted documents. */
function InvoiceTable({ base }: { base: string }) {
    const [invoices] = useApi(`${base}/invoices`, schemas.zPaymentInvoice.array());

    return (
        <Table wrap>
            <TableBody>
                {invoices.map((row) => {
                    const currency = row.currency.toUpperCase();
                    const fractionDigits =
                        new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions()
                            .maximumFractionDigits ?? 2;

                    return (
                        <TableRow key={row.id}>
                            <TableCell>
                                {row.hosted_invoice_url !== null && row.hosted_invoice_url !== '' ? (
                                    <Link href={row.hosted_invoice_url} isExternalLink>
                                        {row.number ?? row.id}
                                    </Link>
                                ) : (
                                    (row.number ?? row.id)
                                )}
                            </TableCell>
                            <TableCell>
                                <Timestamp value={row.created_at} format="date" timeZone="UTC" />
                            </TableCell>
                            <TableCell align="end">
                                <Currency value={row.total / 10 ** fractionDigits} currency={currency} />
                            </TableCell>
                            <TableCell>
                                <Badge variant="secondary">{row.status?.replaceAll('_', ' ') ?? 'Unknown'}</Badge>
                            </TableCell>
                            <TableCell>
                                {row.has_pdf ? (
                                    <Link href={`${base}/invoices/${row.id}/pdf`} isExternalLink>
                                        PDF
                                    </Link>
                                ) : null}
                            </TableCell>
                        </TableRow>
                    );
                })}
                {invoices.length === 0 && (
                    <TableRow>
                        <TableCell colSpan={5} align="center">
                            <Empty title="No data" />
                        </TableCell>
                    </TableRow>
                )}
            </TableBody>
        </Table>
    );
}
