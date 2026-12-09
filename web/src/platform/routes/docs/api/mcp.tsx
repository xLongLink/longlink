import { Stack } from '@/components/longlink/layout/stack';
import { DocumentationArticle } from '@/platform/layouts/documentation-article';

const article = {
    title: 'MCP | LongLink Platform Documentation',
    description: 'Connect to the LongLink Platform with the Model Context Protocol.',
    toc: [{ id: 'mcp', label: 'MCP', level: 1 }],
    lastUpdated: '2026-12-09',
    editUrl: 'https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/docs/api/mcp.tsx'
};

/** Explains account-level MCP setup, consent, and connection limits. */
export default function Mcp() {
    return (
        <DocumentationArticle article={article}>
            <Stack gap={5}>
                <h1 className="font-semibold tracking-tight text-4xl" id="mcp">
                    MCP
                </h1>
                <p>
                    Connect your LongLink account once to use tools from multiple Solutions. In Account Settings, open
                    Connected apps and copy the MCP server URL. Add it as a remote Streamable HTTP server in your AI
                    client.
                </p>
                <p>
                    Sign in through LongLink, choose one organization, and select up to 100 Solutions. Only Solutions
                    with your assigned runtime permissions are available. Each operation is exposed as its own tool,
                    with a stable name scoped to its Solution.
                </p>
                <p>
                    Connections use OAuth authorization codes with PKCE and public client registration. Credentials
                    expire after 30 days; reconnect when they expire. Refresh tokens are not supported. LongLink does
                    not send your browser cookies or OAuth tokens to Solution runtimes.
                </p>
                <p>
                    Current permissions are checked for discovery and invocation. New Solutions do not expand an
                    existing grant. In Connected apps, remove Solutions from a grant or disconnect an app. To add
                    Solutions, authorize a new connection in your AI client.
                </p>
                <p>
                    Solutions must be running and built with an SDK that publishes operation metadata. Unavailable
                    Solutions are omitted from discovery without blocking other Solutions. Calls time out after 120
                    seconds. If tools are missing, check Solution readiness and your assigned role, rebuild older
                    Solutions, then refresh the tool list in your client.
                </p>
                <p>
                    Provider packages live in the repository&apos;s ext directory, with separate manifests for each
                    provider and shared branding assets. Build the OpenAI package with{' '}
                    <code>python ext/build.py --provider openai --output longlink-openai.zip</code>. For self-hosted
                    LongLink, add <code>--url https://your-longlink-host</code>; this updates both MCP and OAuth
                    endpoints. Only OpenAI packaging is currently available. ChatGPT and Codex compatibility must be
                    verified separately; marketplace approval is separate from package installation. Microsoft
                    365&apos;s read-only connector requires a separate search/fetch integration.
                </p>
            </Stack>
        </DocumentationArticle>
    );
}
