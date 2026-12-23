import { Empty, Heading, Separator, Stack, Table, TableBody, TableCell, TableRow } from '@xlonglink/core/ui';
import type { ReactElement } from 'react';

interface SectionProps {
    title: string;
    level?: 2 | 3;
    action?: ReactElement | false;
}

interface RowsProps {
    columns: number;
    children: ReactElement[];
}

export function SettingsSection({ title, level = 2, action, children }: SectionProps & { children: ReactElement }) {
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
            {children}
        </Stack>
    );
}

export function SettingsRows({ columns, children }: RowsProps) {
    return (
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
    );
}

export function SettingsTable({ columns, children, ...section }: SectionProps & RowsProps) {
    return (
        <SettingsSection {...section}>
            <SettingsRows columns={columns}>{children}</SettingsRows>
        </SettingsSection>
    );
}
