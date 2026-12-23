import { Empty, Heading, Separator, Stack, Table, TableBody, TableCell, TableRow } from '@xlonglink/core/ui';
import type { ReactElement } from 'react';

interface SettingsTableProps {
    title: string;
    level?: 2 | 3;
    action?: ReactElement | false;
    columns: number;
    children: ReactElement[];
}

export function SettingsTable({ title, level = 2, action, columns, children }: SettingsTableProps) {
    const nested = level === 3;
    return (
        <Stack gap={0}>
            <Stack gap={nested ? 3 : 4}>
                <Stack gap={2} direction="horizontal" justify="between" align="center" wrap="wrap">
                    {nested ? (
                        <Heading level={3} size={4}>
                            {title}
                        </Heading>
                    ) : (
                        <Heading level={2}>{title}</Heading>
                    )}
                    {action}
                </Stack>
                <Separator />
            </Stack>
            <Table wrap>
                <TableBody>
                    {children.length ? (
                        children
                    ) : (
                        <TableRow>
                            <TableCell colSpan={columns} align="center">
                                <Empty title="No data" />
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
        </Stack>
    );
}
