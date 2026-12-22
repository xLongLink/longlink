import { useQuery } from '@tanstack/react-query';
import {
    Avatar,
    Badge,
    Box,
    Button,
    Card,
    Empty,
    Heading,
    Image,
    Item,
    Pagination,
    Skeleton,
    Stack,
    Text
} from '@xlonglink/core/ui';
import { useState } from 'react';
import type { z } from 'zod';

import { Page, Section } from '@/components/ui/page';
import { zPagePublicSolution } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';

const pageSize = 25;

/** Lists public Solutions with their live display metadata. */
export default function ExploreSolutions() {
    const [page, setPage] = useState(1);
    const path = `/api/v1/public/solutions?page=${page}&page_size=${pageSize}`;
    const { data, isPending, isError, refetch } = useQuery(apiQueryOptions(path, zPagePublicSolution));
    const solutions = isError ? [] : (data?.items ?? []);
    const total = data?.total ?? 0;

    function reload() {
        if (!isError && page > 1) setPage(1);
        else void refetch();
    }

    function renderResults() {
        if (isPending) return <LoadingSolutions />;
        if (isError || solutions.length === 0)
            return <EmptySolutions failed={isError} firstPage={page === 1} onRetry={reload} />;
        return (
            <>
                <Stack as="ul" gap={4}>
                    {solutions.map((solution) => (
                        <SolutionCard key={solution.id} solution={solution} />
                    ))}
                </Stack>
                {total > pageSize && (
                    <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={setPage} />
                )}
            </>
        );
    }

    return (
        <Page title="Explore | LongLink" description="Browse public solutions on LongLink.">
            <Section>
                <Stack
                    as="section"
                    container="3xl"
                    padding={0}
                    gap={4}
                    aria-label="Public solutions"
                    aria-busy={isPending}
                >
                    {renderResults()}
                </Stack>
            </Section>
        </Page>
    );
}

function LoadingSolutions() {
    return (
        <Stack gap={4} role="status" aria-label="Loading solutions">
            {[0, 1, 2].map((index) => (
                <Card key={index}>
                    <Stack gap={4}>
                        <Stack direction="horizontal" align="start" justify="between" gap={4}>
                            <Box width="66.67%">
                                <Stack gap={2}>
                                    <Box height="1.75rem">
                                        <Skeleton shape="block" />
                                    </Box>
                                    <Stack direction="horizontal" align="center" gap={2}>
                                        <Box width="1.5rem" height="1.5rem">
                                            <Skeleton shape="block" />
                                        </Box>
                                        <Box height="1.25rem" width="50%">
                                            <Skeleton shape="block" />
                                        </Box>
                                    </Stack>
                                </Stack>
                            </Box>
                            <Box width="3rem">
                                <Skeleton />
                            </Box>
                        </Stack>
                        <Stack gap={2}>
                            <Box height="1.25rem" width="100%">
                                <Skeleton shape="block" />
                            </Box>
                            <Box height="1.25rem" width="75%">
                                <Skeleton shape="block" />
                            </Box>
                        </Stack>
                    </Stack>
                </Card>
            ))}
        </Stack>
    );
}
type PublicSolution = z.output<typeof zPagePublicSolution>['items'][number];
function SolutionCard({ solution }: { solution: PublicSolution }) {
    return (
        <li>
            <Card href={`/${solution.organization.id}/${solution.id}`} label={solution.name} padding="none">
                {solution.banner && (
                    <Image
                        src={solution.banner}
                        alt=""
                        fit="contain"
                        maxHeight={256}
                        hideOnError
                        loading="lazy"
                        referrerPolicy="no-referrer"
                    />
                )}
                <Stack gap={4} padding={4}>
                    <SolutionHeader solution={solution} />
                    {Boolean(solution.description) && (
                        <Text as="p" size="sm">
                            {solution.description}
                        </Text>
                    )}
                </Stack>
            </Card>
        </li>
    );
}
function SolutionHeader({ solution }: { solution: PublicSolution }) {
    const version = solution.deployed_version ?? '';
    return (
        <Stack direction="horizontal" align="start" justify="between" gap={4}>
            <Item size="fill">
                <Stack gap={1}>
                    <Heading level={2} size={4}>
                        {solution.name}
                    </Heading>
                    <Stack direction="horizontal" align="center" gap={2}>
                        <Avatar shape="rounded" size="sm" name={solution.organization.name} aria-hidden />
                        <Text as="p" size="sm" tone="muted">
                            {solution.organization.name}
                        </Text>
                    </Stack>
                </Stack>
            </Item>
            {version && (
                <Box maxWidth="7rem">
                    <Badge variant="outline" title={version}>
                        <Text maxLines={1} tone="muted" tabularNums>
                            v{version.replace(/^v/u, '')}
                        </Text>
                    </Badge>
                </Box>
            )}
        </Stack>
    );
}

function EmptySolutions({ failed, firstPage, onRetry }: { failed: boolean; firstPage: boolean; onRetry: () => void }) {
    const action = firstPage ? 'Refresh' : 'First page';
    return (
        <Box overflow="clip" background="outline" padding={4} role="status">
            <Empty title={failed ? 'Unable to load solutions' : 'No public solutions'}>
                <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                    {failed ? 'Retry' : action}
                </Button>
            </Empty>
        </Box>
    );
}
