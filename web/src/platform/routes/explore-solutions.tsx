import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { apiQueryOptions } from '@/lib/react-query';
import { zPagePublicSolution } from '@/lib/generated/platform-api-v1/zod.gen';
import {
    Box,
    Card,
    Heading,
    Item,
    Stack,
    Text,
    Badge,
    Empty,
    Avatar,
    Pagination,
    Button,
    Skeleton
} from '@xlonglink/core/ui';

const pageSize = 25;

function SolutionBanner({ src }: { src?: string | null }) {
    const [failed, setFailed] = useState(false);

    if (failed || typeof src !== 'string' || src === '') return null;

    return (
        <img
            src={src}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-h-64 w-full object-contain"
            onError={() => setFailed(true)}
        />
    );
}

/** Lists public Solutions with their live display metadata. */
export default function ExploreSolutions() {
    const [page, setPage] = useState(1);
    const path = `/api/v1/public/solutions?page=${page}&page_size=${pageSize}`;
    const { data, isPending, isError, refetch } = useQuery(apiQueryOptions(path, zPagePublicSolution));
    const solutions = isError ? [] : (data?.items ?? []);
    const total = data?.total ?? 0;

    let results;
    if (isPending) {
        results = (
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
    } else if (isError) {
        results = (
            <Box overflow="clip" background="outline" padding={4} role="status">
                <Empty title="Unable to load solutions">
                    <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
                        Retry
                    </Button>
                </Empty>
            </Box>
        );
    } else if (solutions.length === 0) {
        results = (
            <Box overflow="clip" background="outline" padding={4} role="status">
                <Empty title="No public solutions">
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                            if (page > 1) {
                                setPage(1);

                                return;
                            }

                            void refetch();
                        }}
                    >
                        {page > 1 ? 'First page' : 'Refresh'}
                    </Button>
                </Empty>
            </Box>
        );
    } else {
        results = (
            <>
                <Stack as="ul" gap={4}>
                    {solutions.map((solution) => {
                        const version = solution.deployed_version ?? '';

                        return (
                            <li key={solution.id}>
                                <Link
                                    to={`/${solution.organization.id}/${solution.id}`}
                                    className="block rounded-xl wrap-anywhere hover:ring-1 hover:ring-foreground/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                >
                                    <Card padding="none">
                                        <SolutionBanner key={solution.banner} src={solution.banner} />
                                        <Stack gap={4} padding={4}>
                                            <Stack direction="horizontal" align="start" justify="between" gap={4}>
                                                <Item size="fill">
                                                    <Stack gap={1}>
                                                        <Heading level={2} size={4}>
                                                            {solution.name}
                                                        </Heading>
                                                        <Stack direction="horizontal" align="center" gap={2}>
                                                            <Avatar
                                                                shape="rounded"
                                                                size="sm"
                                                                name={solution.organization.name}
                                                                aria-hidden
                                                            />
                                                            <Text as="p" size="sm" tone="muted">
                                                                {solution.organization.name}
                                                            </Text>
                                                        </Stack>
                                                    </Stack>
                                                </Item>
                                                {version && (
                                                    <Badge variant="outline">
                                                        <span className="min-w-0 text-muted-foreground tabular-nums whitespace-normal [overflow-wrap:anywhere]">
                                                            v{version.replace(/^v/u, '')}
                                                        </span>
                                                    </Badge>
                                                )}
                                            </Stack>
                                            {Boolean(solution.description) && (
                                                <Text as="p" size="sm">
                                                    {solution.description}
                                                </Text>
                                            )}
                                        </Stack>
                                    </Card>
                                </Link>
                            </li>
                        );
                    })}
                </Stack>
                {total > pageSize && (
                    <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={setPage} />
                )}
            </>
        );
    }

    return (
        <Stack as="section" container="3xl" gap={4} aria-label="Public solutions" aria-busy={isPending}>
            {results}
        </Stack>
    );
}
