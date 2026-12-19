import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { apiQueryOptions } from '@/lib/react-query';
import { zPagePublicSolution } from '@/lib/generated/platform-api-v1/zod.gen';
import { Stack, Badge, Empty, Avatar, Pagination, Button, Skeleton } from '@xlonglink/core';

const pageSize = 25;

function SolutionBanner({ src }: { src: string }) {
    const [failed, setFailed] = useState(false);

    if (failed) return null;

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

    return (
        <section
            aria-label="Public solutions"
            aria-busy={isPending}
            className="flex flex-col p-6 gap-4 mx-auto w-full min-w-0 max-w-[800px]"
        >
            {isPending ? (
                <div role="status" aria-label="Loading solutions" className="flex flex-col gap-4 min-w-0">
                    {[0, 1, 2].map((index) => (
                        <div
                            key={index}
                            className="flex flex-col p-6 gap-4 min-w-0 overflow-clip border border-border bg-card"
                        >
                            <div className="flex items-start justify-between gap-4 min-w-0">
                                <div className="flex flex-col gap-2 w-2/3 min-w-0">
                                    <span className="block h-7 w-full">
                                        <Skeleton shape="block" />
                                    </span>
                                    <Stack direction="horizontal" align="center" gap={2}>
                                        <span className="block size-6 shrink-0 rounded-lg">
                                            <Skeleton shape="block" />
                                        </span>
                                        <span className="block h-5 w-1/2">
                                            <Skeleton shape="block" />
                                        </span>
                                    </Stack>
                                </div>
                                <span className="block h-4 w-12">
                                    <Skeleton shape="block" />
                                </span>
                            </div>
                            <Stack gap={2}>
                                <span className="block h-5 w-full">
                                    <Skeleton shape="block" />
                                </span>
                                <span className="block h-5 w-3/4">
                                    <Skeleton shape="block" />
                                </span>
                            </Stack>
                        </div>
                    ))}
                </div>
            ) : isError ? (
                <div className="min-w-0 overflow-clip border border-border bg-transparent p-4" role="status">
                    <Empty title="Unable to load solutions">
                        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
                            Retry
                        </Button>
                    </Empty>
                </div>
            ) : solutions.length === 0 ? (
                <div className="min-w-0 overflow-clip border border-border bg-transparent p-4" role="status">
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
                </div>
            ) : (
                <>
                    <ul className="flex min-w-0 flex-col gap-4">
                        {solutions.map((solution) => {
                            const { banner } = solution;

                            return (
                                <li key={solution.id} className="min-w-0">
                                    <Link
                                        to={`/${solution.organization.id}/${solution.id}`}
                                        className="group flex min-w-0 flex-col overflow-hidden border border-border bg-card text-foreground hover:border-foreground/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                    >
                                        {banner && <SolutionBanner key={banner} src={banner} />}
                                        <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
                                            <div className="flex items-start justify-between gap-4 min-w-0">
                                                <div className="flex flex-col gap-1 min-w-0 flex-1">
                                                    <h2 className="text-xl leading-snug font-semibold tracking-tight [overflow-wrap:anywhere] group-hover:underline group-focus-visible:underline">
                                                        {solution.name}
                                                    </h2>
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <Avatar
                                                            shape="rounded"
                                                            size="sm"
                                                            name={solution.organization.name}
                                                            aria-hidden
                                                        />
                                                        <p className="min-w-0 text-sm leading-normal text-muted-foreground [overflow-wrap:anywhere]">
                                                            {solution.organization.name}
                                                        </p>
                                                    </div>
                                                </div>
                                                {solution.deployed_version && (
                                                    <Badge variant="outline">
                                                        <span className="min-w-0 text-muted-foreground tabular-nums whitespace-normal [overflow-wrap:anywhere]">
                                                            v{solution.deployed_version.replace(/^v/, '')}
                                                        </span>
                                                    </Badge>
                                                )}
                                            </div>
                                            {solution.description && (
                                                <p className="text-sm leading-relaxed text-foreground/80 [overflow-wrap:anywhere]">
                                                    {solution.description}
                                                </p>
                                            )}
                                        </div>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                    {total > pageSize && (
                        <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={setPage} />
                    )}
                </>
            )}
        </section>
    );
}
