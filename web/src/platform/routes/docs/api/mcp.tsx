import { Stack } from '@/components/longlink/layout/stack';
import { DocumentationArticle } from '@/platform/layouts/documentation-article';
import { CodeBlock, CodeBlockCopyButton } from '@/components/reui/code-block/code-block';

const article = {
    title: 'MCP | LongLink Platform Documentation',
    description: 'Connect to the LongLink Platform with the Model Context Protocol.',
    toc: [
        { id: 'mcp', label: 'MCP', level: 1 },
        { id: 'claude', label: 'Claude', level: 2 },
        { id: 'gemini', label: 'Gemini CLI', level: 2 },
        { id: 'cursor', label: 'Cursor', level: 2 },
        { id: 'kimi', label: 'Kimi Code', level: 2 },
        { id: 'grok', label: 'Grok Build', level: 2 },
        { id: 'copilot', label: 'GitHub Copilot', level: 2 },
        { id: 'm365', label: 'Microsoft 365 Copilot', level: 2 },
        { id: 'claude-review', label: 'Claude directory submission', level: 2 }
    ],
    lastUpdated: '2026-12-10',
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
                    Each provider has a self-contained plugin folder under <code>ext/</code>. From the provider&apos;s
                    folder, run <code>zip -r ../../longlink-openai.zip .</code> for OpenAI or{' '}
                    <code>zip -r ../../longlink-claude.zip .</code> for Claude, or{' '}
                    <code>zip -r ../../longlink-gemini.zip .</code> for Gemini CLI, or{' '}
                    <code>zip -r ../../longlink-cursor.zip .</code> for Cursor, or{' '}
                    <code>zip -r ../../longlink-kimi.zip .</code> for Kimi Code, or{' '}
                    <code>zip -r ../../longlink-grok.zip .</code> for Grok Build, or{' '}
                    <code>zip -r ../../longlink-copilot.zip .</code> for GitHub Copilot, or{' '}
                    <code>zip -r ../../longlink-m365.zip .</code> for Microsoft 365 Copilot. Include hidden files and
                    keep the folder&apos;s contents at the ZIP root. GitHub releases create and attach these ZIPs
                    automatically. These clients use the same authenticated MCP endpoint, with separate package formats.
                    Client compatibility and marketplace approval are separate from package installation. Microsoft
                    365&apos;s package is an agent template that requires OAuth provisioning before upload.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="claude">
                    Claude
                </h2>
                <p>
                    In Claude chat, add a custom connector using <code>https://www.longlink.dev/api/v1/mcp</code>, or
                    your self-hosted Platform&apos;s MCP URL. Leave OAuth client credentials empty: LongLink supports
                    public Dynamic Client Registration and S256 PKCE. Complete LongLink sign-in and choose your
                    organization and Solutions. Team and Enterprise users may need an owner to add the connector first.
                </p>
                <p>
                    In Claude Code, download <code>longlink-claude-&lt;tag&gt;.zip</code> from a GitHub release, then
                    extract it and load the plugin:
                </p>
                <CodeBlock
                    language="bash"
                    code={`unzip "longlink-claude-<tag>.zip" -d longlink-claude
claude --plugin-dir ./longlink-claude`}
                >
                    <CodeBlockCopyButton />
                </CodeBlock>
                <p>
                    Open <code>/mcp</code> in a Claude Code session and authenticate the LongLink server. The hosted
                    Claude apps use <code>https://claude.ai/api/mcp/auth_callback</code>; Claude Code registers its own
                    loopback callback. No API keys, browser cookies, or private Solution URLs belong in the plugin
                    configuration.
                </p>
                <p>
                    To test an unpublished checkout, run <code>claude --plugin-dir ./ext/claude</code>. For a
                    self-hosted installation, copy that folder and replace the server URL in <code>.mcp.json</code> with{' '}
                    <code>https://your-longlink-host/api/v1/mcp</code>. Load that copy with{' '}
                    <code>claude --plugin-dir ./longlink-claude</code>, or ZIP its contents to upload to Claude chat.
                    For OpenAI, update both the server URL and all three OAuth URLs in <code>ext/openai/mcp.json</code>{' '}
                    before packaging your copy. GitHub releases attach the hosted Claude package as{' '}
                    <code>longlink-claude-&lt;tag&gt;.zip</code>. Claude chat can also upload this ZIP under Customize →
                    Plugins, then connect LongLink under the plugin&apos;s Connectors. Test chat and Claude Code
                    separately.
                </p>
                <p>
                    The plugin adds no skills, local processes, or interactive UI. Available actions come from the
                    selected Solutions, not a fixed set of LongLink business tools. Requests and tool arguments go
                    through the LongLink Platform to the authorized Solution; tool descriptions and results return to
                    Claude and may contain personal or business data. Review the Solution&apos;s behavior and your
                    Claude plan&apos;s data handling before connecting. Access expires after 30 days without refresh
                    tokens; reconnect then, or disconnect earlier in Account Settings → Connected apps.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="gemini">
                    Gemini CLI
                </h2>
                <p>
                    Download <code>longlink-gemini-&lt;tag&gt;.zip</code> from a GitHub release. Extract it and install
                    the folder containing <code>gemini-extension.json</code>:
                </p>
                <CodeBlock
                    language="bash"
                    code={`unzip "longlink-gemini-<tag>.zip" -d longlink
gemini extensions install ./longlink
gemini extensions list`}
                >
                    <CodeBlockCopyButton />
                </CodeBlock>
                <p>
                    Review and accept the extension installation prompt, then restart Gemini CLI. For a checkout,
                    install <code>./ext/gemini</code> instead. Installation copies the folder: after changing your local
                    source, run <code>gemini extensions update longlink</code> and restart the session. This package
                    targets Gemini CLI extensions, not the consumer Gemini app.
                </p>
                <p>
                    In a session, run <code>/mcp auth longlink</code> and complete LongLink sign-in in your browser.
                    Choose your organization and authorized Solutions, then use <code>/mcp</code> to inspect available
                    tools. Gemini CLI discovers OAuth endpoints and registers a public client using PKCE. Allow the
                    browser to return to its local callback. No static client credentials, authorization headers, or
                    private Solution endpoints belong in the extension.
                </p>
                <p>
                    For self-hosting, replace <code>mcpServers.longlink.httpUrl</code> in your copy of{' '}
                    <code>gemini-extension.json</code> with <code>https://your-longlink-host/api/v1/mcp</code> before
                    installing it. Use <code>httpUrl</code> for Streamable HTTP, not <code>url</code>, which selects
                    SSE. Existing <code>longlink</code> server settings in <code>~/.gemini/settings.json</code> or
                    workspace settings can override extension configuration; check them if the wrong endpoint loads.
                </p>
                <p>
                    Ask Gemini CLI to list tools for a selected Solution, then request a read operation on sample data.
                    Review arguments before approving writes. The extension adds no commands, skills, hooks, local
                    processes, or automatic tool approvals. Gemini receives tool descriptions and results, which may
                    contain personal or business data; LongLink routes arguments to the authorized Solution. Review your
                    Gemini CLI account&apos;s data handling and the Solution&apos;s behavior before connecting.
                    Reconnect after the 30-day access expires; LongLink does not issue refresh tokens.
                </p>
                <p>
                    Disable the extension with <code>gemini extensions disable longlink</code>, or remove it with{' '}
                    <code>gemini extensions uninstall longlink</code>. Revoke its authorization separately in
                    LongLink&apos;s Connected apps. See the{' '}
                    <a href="https://geminicli.com/docs/extensions/reference/">extension reference</a>,{' '}
                    <a href="https://www.longlink.dev/privacy">privacy policy</a>, and{' '}
                    <a href="https://github.com/xLongLink/longlink/issues">support page</a>. ZIP distribution does not
                    imply directory indexing or verified authenticated client compatibility.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="cursor">
                    Cursor
                </h2>
                <p>
                    Download <code>longlink-cursor-&lt;tag&gt;.zip</code> from a GitHub release and extract its contents
                    into <code>~/.cursor/plugins/local/longlink/</code>. Keep <code>.cursor-plugin/plugin.json</code>,{' '}
                    <code>mcp.json</code>, and <code>assets/</code> inside that folder. For a checkout, copy{' '}
                    <code>ext/cursor/</code> there instead. Reload Cursor and enable the LongLink MCP server in its
                    plugin and MCP settings. Enterprise administrators may need to allow local plugin imports.
                </p>
                <p>
                    Alternatively, merge the server entry from <code>ext/cursor/mcp.json</code> into your existing{' '}
                    <code>.cursor/mcp.json</code> for one project or <code>~/.cursor/mcp.json</code> for your account.
                    Preserve other server entries and use either the plugin or manual configuration, not both. For
                    self-hosting, replace the URL in your copy with <code>https://your-longlink-host/api/v1/mcp</code>.
                </p>
                <p>
                    Connect the server and complete LongLink OAuth sign-in, choosing your organization and authorized
                    Solutions. Cursor supports public client registration and PKCE; no static client ID, secret,
                    authorization header, or private Solution endpoint belongs in this package. Reconnect when the
                    30-day access expires. Ask Cursor to list tools for a selected Solution, then request a read
                    operation with sample data. Review tool arguments before approving any write.
                </p>
                <p>
                    The plugin runs no local commands and adds no skills or rules. Tool descriptions, arguments, and
                    results may contain business or personal data: Cursor receives tool descriptions and results, while
                    LongLink routes calls to the authorized Solution. Review your Cursor plan&apos;s data handling and
                    the Solution&apos;s behavior. Revoke access in LongLink&apos;s Connected apps. Listing resources are
                    the <a href="https://www.longlink.dev/privacy">privacy policy</a>,{' '}
                    <a href="https://www.longlink.dev/terms">terms</a>,{' '}
                    <a href="https://github.com/xLongLink/longlink/issues">support page</a>, and{' '}
                    <code>ext/cursor/assets/logo.svg</code>.
                </p>
                <p>
                    Cursor&apos;s <a href="https://cursor.com/docs/reference/plugins">plugin reference</a> defines the
                    package format. A release ZIP is not a marketplace listing; submission, provider review, and live
                    authenticated client verification are separate from package delivery.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="kimi">
                    Kimi Code
                </h2>
                <p>
                    Download <code>longlink-kimi-&lt;tag&gt;.zip</code> from a GitHub release and extract it into a
                    folder containing <code>kimi.plugin.json</code>. In a current Kimi Code CLI session, install that
                    folder with <code>/plugins install /absolute/path/to/longlink-kimi</code>, then run{' '}
                    <code>/reload</code>. For a checkout, use the absolute path to <code>ext/kimi</code>. The release
                    ZIP&apos;s plugin version matches the LongLink release tag.
                </p>
                <p>
                    Run <code>/plugins info longlink</code> to inspect the plugin and <code>/mcp</code> to check its
                    server. Its runtime name is <code>plugin-longlink:longlink</code>. Use{' '}
                    <code>/mcp-config login plugin-longlink:longlink</code> to authorize in your browser, then choose
                    your LongLink organization and authorized Solutions. Kimi Code supports MCP OAuth; this package
                    contains no tokens, static authorization headers, client secrets, or private Solution URLs. This
                    targets Kimi Code plugins, not the consumer Kimi website or the retired Python CLI.
                </p>
                <p>
                    For self-hosting, replace <code>mcpServers.longlink.url</code> in your copy of{' '}
                    <code>kimi.plugin.json</code> with <code>https://your-longlink-host/api/v1/mcp</code> before
                    installing. Kimi Code copies local plugins to its managed directory: reinstall your source folder
                    after changes, then reload. Do not also configure the same server manually in{' '}
                    <code>~/.kimi-code/mcp.json</code> or project settings.
                </p>
                <p>
                    Ask Kimi Code to list tools from a selected Solution and read sample records. Review arguments
                    before approving writes; avoid broad auto-approval rules. The plugin adds no skills, commands,
                    hooks, local processes, or system-prompt instructions. Kimi receives tool descriptions and results,
                    which may contain personal or business data; LongLink sends arguments to the authorized Solution.
                    Review your Kimi plan&apos;s data handling and the Solution&apos;s behavior before connecting.
                    Reconnect after the 30-day access expires; LongLink does not issue refresh tokens.
                </p>
                <p>
                    Disable with <code>/plugins disable longlink</code> or remove with{' '}
                    <code>/plugins remove longlink</code>, then reload. Revoke authorization separately in
                    LongLink&apos;s Connected apps. See Kimi Code&apos;s{' '}
                    <a href="https://moonshotai.github.io/kimi-code/en/customization/plugins.html">plugin reference</a>,
                    the <a href="https://www.longlink.dev/privacy">privacy policy</a>,{' '}
                    <a href="https://www.longlink.dev/terms">terms</a>, and{' '}
                    <a href="https://github.com/xLongLink/longlink/issues">support page</a>. ZIP distribution does not
                    imply marketplace listing or verified authenticated client compatibility.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="grok">
                    Grok Build
                </h2>
                <p>
                    Download <code>longlink-grok-&lt;tag&gt;.zip</code> from a GitHub release. Extract its contents,
                    including hidden files, and load the folder in the Grok Build Terminal UI:
                </p>
                <CodeBlock
                    language="bash"
                    code={`unzip "longlink-grok-<tag>.zip" -d longlink-grok
grok --plugin-dir ./longlink-grok`}
                >
                    <CodeBlockCopyButton />
                </CodeBlock>
                <p>
                    Keep <code>.grok-plugin/plugin.json</code>, <code>.mcp.json</code>, and <code>assets/</code> at the
                    extracted folder&apos;s root. For a checkout, use <code>grok --plugin-dir ./ext/grok</code>. For
                    persistent user installation, place the extracted folder at <code>~/.grok/plugins/longlink/</code>{' '}
                    and start a new session. The ZIP&apos;s manifest version matches the LongLink release tag. This
                    targets Grok Build, not consumer Grok chat.
                </p>
                <p>
                    Open <code>/mcps</code> to inspect the plugin&apos;s server and press <code>i</code> on its entry to
                    authenticate. Complete LongLink sign-in in your browser and choose your organization and authorized
                    Solutions. Grok Build supports OAuth for remote HTTP MCP servers; no static credentials,
                    authorization headers, or private Solution endpoints belong in this package. Use{' '}
                    <code>grok inspect</code> to check configuration origins if another LongLink server is loaded.
                </p>
                <p>
                    For self-hosting, replace <code>mcpServers.longlink.url</code> in your copy of{' '}
                    <code>.mcp.json</code> with <code>https://your-longlink-host/api/v1/mcp</code> and restart. Use
                    either plugin loading or a manual MCP configuration, not both. To connect without the plugin, run{' '}
                    <code>grok mcp add --transport http longlink https://www.longlink.dev/api/v1/mcp</code>.
                </p>
                <p>
                    Ask Grok Build to list tools for a selected Solution, then read sample records. Review tool
                    arguments before approving writes. The plugin adds no skills, commands, hooks, local processes, or
                    automatic approvals. Grok receives tool descriptions and results, which may contain business or
                    personal data; LongLink routes arguments to the authorized Solution. Review your Grok plan&apos;s
                    data handling and the Solution&apos;s behavior before connecting. Reconnect after the 30-day
                    authorization expires; LongLink does not issue refresh tokens.
                </p>
                <p>
                    Disable the plugin in <code>/plugins</code> or remove its local folder, then restart. Revoke its
                    authorization separately in LongLink&apos;s Connected apps. See the{' '}
                    <a href="https://docs.grok.com/build/features/skills-plugins-marketplaces">plugin guide</a>,{' '}
                    <a href="https://www.longlink.dev/privacy">privacy policy</a>,{' '}
                    <a href="https://www.longlink.dev/terms">terms</a>, and{' '}
                    <a href="https://github.com/xLongLink/longlink/issues">support page</a>. ZIP delivery does not imply
                    an xAI marketplace listing or verified authenticated client compatibility.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="copilot">
                    GitHub Copilot
                </h2>
                <p>
                    Download <code>longlink-copilot-&lt;tag&gt;.zip</code> from a GitHub release and extract it. The
                    package contains <code>server.json</code> for the MCP Registry and <code>mcp-config.json</code> for
                    native Copilot configuration. It contains no executable server: LongLink runs the shared remote MCP
                    endpoint. Registry metadata versions match LongLink release tags.
                </p>
                <p>
                    Merge the <code>longlink</code> entry from <code>mcp-config.json</code> into{' '}
                    <code>~/.copilot/mcp-config.json</code>, or <code>$COPILOT_HOME/mcp-config.json</code> when that
                    variable is set. Preserve other servers. For a shared workspace, merge its <code>mcpServers</code>{' '}
                    object into workspace-root <code>.mcp.json</code> instead. Do not copy <code>server.json</code> into
                    a client configuration: its <code>remotes</code> format is registry metadata, not a native server
                    entry.
                </p>
                <p>
                    In VS Code, select the Copilot harness and open <strong>Chat: Open Customizations</strong> →{' '}
                    <strong>MCP Servers</strong>. Alternatively, add the HTTP URL{' '}
                    <code>https://www.longlink.dev/api/v1/mcp</code> through that screen and select{' '}
                    <strong>Global → Copilot Global</strong>. Authenticate when prompted, complete LongLink sign-in, and
                    choose your organization and authorized Solutions. Organization policy may restrict MCP access.
                    Native configuration uses <code>mcpServers</code>; legacy editor-managed{' '}
                    <code>.vscode/mcp.json</code> uses a different <code>servers</code> format.
                </p>
                <p>
                    LongLink supports public client registration and S256 PKCE. No client secret, static authorization
                    header, browser cookie, or private Solution endpoint belongs in the package. For self-hosting,
                    replace the <code>longlink.url</code> value in your client configuration with{' '}
                    <code>https://your-longlink-host/api/v1/mcp</code>. Do not publish private endpoints to the
                    registry. Configure the client where Copilot runs; remote hosts do not automatically share local
                    sign-in state.
                </p>
                <p>
                    Ask Copilot to list tools from a selected Solution and read sample records, then inspect the actual
                    tool call and result. <code>tools: [&quot;*&quot;]</code> makes the authorized server&apos;s tools
                    available but does not bypass approvals or LongLink permissions. Review arguments before writes.
                    Copilot receives tool descriptions and results, which may contain personal or business data;
                    LongLink routes arguments to the authorized Solution. Review your Copilot plan&apos;s data handling.
                    Reconnect when the 30-day grant expires, or revoke it earlier in LongLink&apos;s Connected apps.
                    Removing client configuration alone does not revoke authorization.
                </p>
                <p>
                    The registry candidate is <code>io.github.xLongLink/longlink</code>. Its metadata follows the{' '}
                    <a href="https://modelcontextprotocol.io/registry/remote-servers">remote server specification</a>.
                    Publishing requires verified namespace ownership and a working public endpoint; a remote-only
                    listing needs no npm package. ZIP delivery neither publishes this record nor guarantees inclusion in{' '}
                    <a href="https://github.com/mcp">GitHub&apos;s MCP Registry</a>. Directory publication and
                    authenticated client verification are separate from package delivery.
                </p>
                <p>
                    See the{' '}
                    <a href="https://code.visualstudio.com/docs/agents/reference/mcp-configuration">
                        Copilot configuration reference
                    </a>
                    , <a href="https://www.longlink.dev/privacy">privacy policy</a>,{' '}
                    <a href="https://www.longlink.dev/terms">terms</a>, and{' '}
                    <a href="https://github.com/xLongLink/longlink/issues">support page</a>. This integration is for
                    GitHub Copilot, not Microsoft 365 Copilot.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="m365">
                    Microsoft 365 Copilot
                </h2>
                <p>
                    Download and extract <code>longlink-m365-&lt;tag&gt;.zip</code>. This is a declarative agent
                    template, not a ready-to-upload app: Microsoft must provision an OAuth configuration before you
                    replace <code>REPLACE_WITH_OAUTH_CONFIG_ID</code> in <code>ai-plugin.json</code>. The package
                    includes an app manifest, agent instructions, a remote MCP action, PNG icons, and public-client
                    registration metadata. The app version matches the LongLink release; schema versions stay fixed.
                </p>
                <p>
                    This agent reuses the shared MCP endpoint and discovers tools for the signed-in user at runtime. It
                    does not index data into Microsoft Graph or implement the separate read-only federated search/fetch
                    connector. Dynamic discovery avoids publishing private Solution endpoints or a fixed tool list for
                    all organizations.
                </p>
                <p>
                    Use a Microsoft 365 test tenant with Copilot access, custom app upload enabled, and administrator
                    approval as required. Follow Microsoft&apos;s{' '}
                    <a href="https://learn.microsoft.com/en-us/plugins/build-mcp-plugins">MCP agent guide</a> with
                    Microsoft 365 Agents Toolkit 6.12.0 or later, or its recommended Work IQ Dev Tools workflow. Use{' '}
                    <code>https://www.longlink.dev/api/v1/mcp</code> as the server URL.
                </p>
                <p>
                    Register a public OAuth client by posting the included <code>client-registration.json</code> to
                    LongLink. Registration creates a client ID, not an access grant; each user still signs in and
                    chooses an organization and authorized Solutions.
                </p>
                <CodeBlock
                    language="bash"
                    code={`curl --fail-with-body https://www.longlink.dev/api/v1/mcp/register \\
  -H 'Content-Type: application/json' \\
  --data-binary @client-registration.json`}
                >
                    <CodeBlockCopyButton />
                </CodeBlock>
                <p>
                    Configure static OAuth with the returned <code>client_id</code>, scope <code>mcp</code>, no client
                    secret, and S256 PKCE enabled. The authorization endpoint is{' '}
                    <code>https://www.longlink.dev/api/v1/mcp/authorize</code>; the token endpoint is{' '}
                    <code>https://www.longlink.dev/api/v1/mcp/token</code>. The registered callback must remain{' '}
                    <code>https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect</code>. LongLink has no refresh
                    tokens; reconnect after the 30-day grant expires. Do not configure a refresh-token grant.
                </p>
                <p>
                    Microsoft&apos;s{' '}
                    <a href="https://learn.microsoft.com/en-us/plugins/plugin-authentication-oauth">OAuth guide</a>{' '}
                    documents public clients with PKCE. Use tooling that supports a public client without a secret. Do
                    not select Microsoft&apos;s dynamic registration option: its{' '}
                    <a href="https://learn.microsoft.com/en-us/plugins/plugin-authentication-dynamic-client-registration">
                        DCR flow currently requires a client secret
                    </a>
                    , which LongLink does not issue. If your host requires a secret or refresh tokens, that
                    authentication path is unsupported; do not disable authentication to make it install.
                </p>
                <p>
                    Provision the OAuth configuration in Microsoft&apos;s token store and copy its auth config ID into{' '}
                    <code>runtimes[0].auth.reference_id</code> in <code>ai-plugin.json</code>. This is not the LongLink
                    client ID. For MCP registrations, Microsoft documents <strong>Any Teams app</strong> as the app
                    restriction; restrict organization access to your test tenant during development. No tokens,
                    cookies, or client secrets belong in the ZIP. For a separate tenant-owned app, use that app&apos;s
                    registered ID in <code>manifest.json</code>.
                </p>
                <p>
                    After provisioning, validate all manifests and run app package validation in Microsoft&apos;s{' '}
                    <a href="https://dev.teams.microsoft.com/tools/store-validation">Developer Portal</a>. From the
                    extracted folder, run <code>zip -r ../longlink-m365-configured.zip .</code> and upload the
                    configured app using your tenant&apos;s supported custom app process. Open LongLink under Agents in
                    Microsoft 365 Copilot and complete LongLink sign-in. An unresolved auth-config placeholder is not
                    installable configuration.
                </p>
                <p>
                    Ask the agent to list available tools and read sample records from a selected Solution. Verify
                    actual tool results, write confirmation, rejection of unauthorized operations, organization
                    isolation, and revocation before wider rollout. Agent instructions request confirmation before
                    writes; they are not an authorization boundary. LongLink enforces current roles and grant scope.
                    Copilot receives tool descriptions and results, which may include business or personal data. Review
                    Microsoft&apos;s tenant data policies and LongLink&apos;s{' '}
                    <a href="https://www.longlink.dev/privacy">privacy policy</a> and{' '}
                    <a href="https://www.longlink.dev/terms">terms</a>.
                </p>
                <p>
                    For self-hosting, replace the server URL and registration, authorization, and token endpoints with
                    your public HTTPS LongLink host before provisioning. To disconnect, revoke the grant in
                    LongLink&apos;s Connected apps and remove the agent from Microsoft 365. Signing out or removing the
                    package alone does not revoke the LongLink grant.
                </p>
                <p>
                    ZIP delivery does not provision a Microsoft tenant, verify authenticated tool calls, or publish a
                    Marketplace listing. Partner Center submission, publisher verification, tenant consent, and
                    certification or review requirements remain separate. See Microsoft&apos;s{' '}
                    <a href="https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/publish">
                        agent publishing guidance
                    </a>{' '}
                    and the <a href="https://github.com/xLongLink/longlink/issues">support page</a>.
                </p>
                <h2 className="font-semibold tracking-tight text-2xl" id="claude-review">
                    Claude directory submission
                </h2>
                <p>
                    A release ZIP is not an approved Anthropic directory listing. Submit the shared remote server as an
                    MCP connector at <a href="https://claude.ai/directory/manage">Anthropic&apos;s developer portal</a>,
                    using the universal URL <code>https://www.longlink.dev/api/v1/mcp</code>, required OAuth sign-in,
                    and Dynamic Client Registration. Self-hosted installations use custom connectors; do not publish
                    private endpoints or credentials. Submission requires a paid Claude plan and an eligible role.
                </p>
                <p>
                    Use the name LongLink and describe it as tools from authorized LongLink Solutions. Listing materials
                    are this setup page, the <a href="https://www.longlink.dev/privacy">privacy policy</a>,{' '}
                    <a href="https://www.longlink.dev/terms">terms</a>,{' '}
                    <a href="https://github.com/xLongLink/longlink/issues">support page</a>, and the shared logo in{' '}
                    <code>ext/claude/.claude-plugin/icon.png</code>. The contact email is <code>info@longlink.dev</code>
                    . Supply truthful data-handling answers for the reviewer&apos;s selected Solutions; their tools may
                    read or write data. Each exposed tool needs a title and accurate read-only or destructive
                    annotations.
                </p>
                <p>
                    Prepare a dedicated test account with sample data, one authorized organization, two selected
                    deployed Solutions, and another unselected Solution. In both chat and Claude Code, discover tools,
                    read sample records, and perform an explicitly requested permitted update. Confirm that the
                    unselected Solution and another organization cannot be accessed. Remove a Solution from Connected
                    apps and verify its tools disappear and old calls fail; disconnect and verify the token is rejected.
                    Share test access only through Anthropic&apos;s requested private channel.
                </p>
                <p>
                    Directory submission and authenticated client verification are outside the ZIP delivery scope of{' '}
                    <a href="https://github.com/xLongLink/longlink/issues/1981">#1981</a>. On December 10, 2026, the
                    publishing account&apos;s portal blocked submission with “Directory submissions need a paid plan.”
                    Continue with an eligible account, published source, and reviewer sample data; record the submission
                    URL and feedback separately. The Claude Code plugin can be distributed as a ZIP without directory
                    approval. For a separate plugin-bundle submission, select <code>xLongLink/longlink</code>, plugin
                    path <code>ext/claude</code>, and branch <code>main</code>. Include setup and data disclosures in
                    the listing README and run the portal&apos;s additional validation before submitting.
                </p>
                <p>
                    A public endpoint check on December 10, 2026 also returned HTTP 404 for <code>/api/v1/mcp</code> and
                    its protected-resource metadata. Deploy and route the matching Platform version before live client
                    testing or submission. Anonymous MCP requests must return HTTP 401 with a{' '}
                    <code>WWW-Authenticate</code> metadata pointer, not an HTML missing-page response.
                </p>
            </Stack>
        </DocumentationArticle>
    );
}
