import { Link } from '@/components/longlink/action/link';
import { Stack } from '@/components/longlink/layout/stack';
import { InlineCode } from '@/components/shadcn/inline-code';
import { DocumentationArticle } from '@/platform/layouts/documentation-article';
import { CodeBlock, CodeBlockCopyButton } from '@/components/reui/code-block/code-block';

const article = {
    description: 'Use database services in a LongLink project.',
    toc: [
        { id: 'database', label: 'Database', level: 1 },
        { id: 'example', label: 'Example', level: 2 },
        { id: 'users-management', label: 'Users management', level: 2 },
        { id: 'migrations', label: 'Migrations', level: 2 }
    ],
    lastUpdated: '2026-09-29',
    editUrl: 'https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/sdk/database.tsx',
    title: 'Database | LongLink Documentation'
};

export default function DocsArticleRoute() {
    return (
        <DocumentationArticle article={article}>
            <Stack gap={5}>
                <h1 className="font-semibold tracking-tight text-4xl" id="database">
                    Database
                </h1>
                <p>
                    Define your data with standard{' '}
                    <Link href="https://sqlmodel.tiangolo.com/" isExternalLink>
                        SQLModel
                    </Link>{' '}
                    models. The database session and connection are already available through{' '}
                    <InlineCode>ctx.database</InlineCode>, so you can work directly with your data without additional
                    setup.
                </p>
                <Stack as="aside" className="border-s border-accent ps-4" gap={0}>
                    <span className="font-semibold">Why?</span>
                    <p>
                        The interface stays the same in every environment: an in-memory SQLite database for isolated
                        tests, a local dev.db file during development, and a solution-scoped schema in the
                        organization&apos;s database when deployed on the LongLink platform.
                    </p>
                </Stack>
                <h2 className="font-semibold tracking-tight text-3xl" id="example">
                    Example
                </h2>
                <CodeBlock
                    code={`from uuid import UUID, uuid4
from sqlmodel import Field, SQLModel
from longlink import Context


class Project(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str


async def create_project(ctx: Context) -> None:
    ctx.database.add(Project(name="Launch"))
    await ctx.database.commit()`}
                    language="python"
                >
                    <CodeBlockCopyButton />
                </CodeBlock>
                <h2 className="font-semibold tracking-tight text-3xl" id="users-management">
                    Users management
                </h2>
                <p>
                    Each Solution owns a <InlineCode>users</InlineCode> table with each known user&apos;s ID, name,
                    email, avatar, and profile update timestamp. Authenticated requests refresh the requesting
                    user&apos;s profile before your route runs. Profiles remain at their last-seen values until the user
                    returns; this table is not an organization membership directory. Use <InlineCode>Audit</InlineCode>{' '}
                    for automatic attribution or standard SQLModel fields and relationships for named user roles.
                </p>
                <p>
                    <InlineCode>Audit</InlineCode> adds creation and update timestamps, matching Platform user IDs, and
                    relationships to local users. Use it only for tables that need this history.
                </p>
                <p>
                    Declare <InlineCode>owner_id</InlineCode> with{' '}
                    <InlineCode>Field(foreign_key="users.id")</InlineCode> and <InlineCode>owner</InlineCode> with{' '}
                    <InlineCode>Relationship</InlineCode>. Set <InlineCode>foreign_keys</InlineCode> to distinguish the
                    owner from audit relationships and <InlineCode>lazy="selectin"</InlineCode> to load the user for
                    async access. Inherit from <InlineCode>SQLModel</InlineCode> instead of{' '}
                    <InlineCode>Audit</InlineCode> if you do not need audit history.
                </p>
                <CodeBlock
                    code={`from uuid import UUID, uuid4
from sqlmodel import Field, Relationship
from longlink import Audit, Context, User


class Project(Audit, table=True):
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    name: str
    owner_id: UUID = Field(foreign_key="users.id")
    owner: User = Relationship(
        sa_relationship_kwargs={"foreign_keys": "[Project.owner_id]", "lazy": "selectin"}
    )


async def create_project(ctx: Context, owner: User) -> Project:
    """Create a project owned by an existing local user."""

    project = Project(name="Launch", owner_id=owner.id, owner=owner)
    ctx.database.add(project)
    await ctx.database.flush()
    return project


# Project structure after flush:
# id: generated UUID; name: "Launch"
# owner_id: owner.id; owner: User relationship
# created_id: request actor's ID; created_by: User relationship when loaded`}
                    language="python"
                >
                    <CodeBlockCopyButton />
                </CodeBlock>
                <h2 className="font-semibold tracking-tight text-3xl" id="migrations">
                    Migrations
                </h2>
                <p>After you add or change database models, run migrations to keep the schema aligned:</p>
                <CodeBlock code="uv run longlink migrate" language="bash">
                    <CodeBlockCopyButton />
                </CodeBlock>
            </Stack>
        </DocumentationArticle>
    );
}
