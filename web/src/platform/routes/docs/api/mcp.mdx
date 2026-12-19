---
description: Connect to the LongLink Platform with the Model Context Protocol.
updated: '2026-12-10'
---

Connect your LongLink account once to use tools from multiple Solutions. In Account Settings, open Connected apps and copy the MCP server URL. Add it as a remote Streamable HTTP server in your AI client.

Sign in through LongLink, choose one organization, and select up to 100 Solutions. Only Solutions with your assigned runtime permissions are available. Each operation is exposed as its own tool, with a stable name scoped to its Solution.

Connections use OAuth authorization codes with PKCE and public client registration. Credentials expire after 30 days; reconnect when they expire. Refresh tokens are not supported. LongLink does not send your browser cookies or OAuth tokens to Solution runtimes.

Current permissions are checked for discovery and invocation. New Solutions do not expand an existing grant. In Connected apps, remove Solutions from a grant or disconnect an app. To add Solutions, authorize a new connection in your AI client.

Solutions must be running and built with an SDK that publishes operation metadata. Unavailable Solutions are omitted from discovery without blocking other Solutions. Calls time out after 120 seconds. If tools are missing, check Solution readiness and your assigned role, rebuild older Solutions, then refresh the tool list in your client.

Each provider has a self-contained plugin folder under `ext/`. From the provider's folder, run `zip -r ../../longlink-openai.zip .` for OpenAI or `zip -r ../../longlink-claude.zip .` for Claude, or `zip -r ../../longlink-gemini.zip .` for Gemini CLI, or `zip -r ../../longlink-cursor.zip .` for Cursor, or `zip -r ../../longlink-kimi.zip .` for Kimi Code, or `zip -r ../../longlink-grok.zip .` for Grok Build, or `zip -r ../../longlink-copilot.zip .` for GitHub Copilot, or `zip -r ../../longlink-m365.zip .` for Microsoft 365 Copilot. Include hidden files and keep the folder's contents at the ZIP root. GitHub releases create and attach these ZIPs automatically. These clients use the same authenticated MCP endpoint, with separate package formats. Client compatibility and marketplace approval are separate from package installation. Microsoft 365's package is an agent template that requires OAuth provisioning before upload.

[Claude](#claude) · [Gemini CLI](#gemini-cli) · [Cursor](#cursor) · [Kimi Code](#kimi-code) · [Grok Build](#grok-build) · [GitHub Copilot](#github-copilot) · [Microsoft 365 Copilot](#microsoft-365-copilot) · [Claude directory submission](#claude-directory-submission)

## Claude

In Claude chat, add a custom connector using `https://www.longlink.dev/api/v1/mcp`, or your self-hosted Platform's MCP URL. Leave OAuth client credentials empty: LongLink supports public Dynamic Client Registration and S256 PKCE. Complete LongLink sign-in and choose your organization and Solutions. Team and Enterprise users may need an owner to add the connector first.

In Claude Code, download `longlink-claude-<tag>.zip` from a GitHub release, then extract it and load the plugin:

```bash
unzip "longlink-claude-<tag>.zip" -d longlink-claude
claude --plugin-dir ./longlink-claude
```

Open `/mcp` in a Claude Code session and authenticate the LongLink server. The hosted Claude apps use `https://claude.ai/api/mcp/auth_callback`; Claude Code registers its own loopback callback. No API keys, browser cookies, or private Solution URLs belong in the plugin configuration.

To test an unpublished checkout, run `claude --plugin-dir ./ext/claude`. For a self-hosted installation, copy that folder and replace the server URL in `.mcp.json` with `https://your-longlink-host/api/v1/mcp`. Load that copy with `claude --plugin-dir ./longlink-claude`, or ZIP its contents to upload to Claude chat. For OpenAI, update both the server URL and all three OAuth URLs in `ext/openai/mcp.json` before packaging your copy. GitHub releases attach the hosted Claude package as `longlink-claude-<tag>.zip`. Claude chat can also upload this ZIP under Customize → Plugins, then connect LongLink under the plugin's Connectors. Test chat and Claude Code separately.

The plugin adds no skills, local processes, or interactive UI. Available actions come from the selected Solutions, not a fixed set of LongLink business tools. Requests and tool arguments go through the LongLink Platform to the authorized Solution; tool descriptions and results return to Claude and may contain personal or business data. Review the Solution's behavior and your Claude plan's data handling before connecting. Access expires after 30 days without refresh tokens; reconnect then, or disconnect earlier in Account Settings → Connected apps.

## Gemini CLI

Download `longlink-gemini-<tag>.zip` from a GitHub release. Extract it and install the folder containing `gemini-extension.json`:

```bash
unzip "longlink-gemini-<tag>.zip" -d longlink
gemini extensions install ./longlink
gemini extensions list
```

Review and accept the extension installation prompt, then restart Gemini CLI. For a checkout, install `./ext/gemini` instead. Installation copies the folder: after changing your local source, run `gemini extensions update longlink` and restart the session. This package targets Gemini CLI extensions, not the consumer Gemini app.

In a session, run `/mcp auth longlink` and complete LongLink sign-in in your browser. Choose your organization and authorized Solutions, then use `/mcp` to inspect available tools. Gemini CLI discovers OAuth endpoints and registers a public client using PKCE. Allow the browser to return to its local callback. No static client credentials, authorization headers, or private Solution endpoints belong in the extension.

For self-hosting, replace `mcpServers.longlink.httpUrl` in your copy of `gemini-extension.json` with `https://your-longlink-host/api/v1/mcp` before installing it. Use `httpUrl` for Streamable HTTP, not `url`, which selects SSE. Existing `longlink` server settings in `~/.gemini/settings.json` or workspace settings can override extension configuration; check them if the wrong endpoint loads.

Ask Gemini CLI to list tools for a selected Solution, then request a read operation on sample data. Review arguments before approving writes. The extension adds no commands, skills, hooks, local processes, or automatic tool approvals. Gemini receives tool descriptions and results, which may contain personal or business data; LongLink routes arguments to the authorized Solution. Review your Gemini CLI account's data handling and the Solution's behavior before connecting. Reconnect after the 30-day access expires; LongLink does not issue refresh tokens.

Disable the extension with `gemini extensions disable longlink`, or remove it with `gemini extensions uninstall longlink`. Revoke its authorization separately in LongLink's Connected apps. See the [extension reference](https://geminicli.com/docs/extensions/reference/), [privacy policy](https://www.longlink.dev/privacy), and [support page](https://github.com/xLongLink/longlink/issues). ZIP distribution does not imply directory indexing or verified authenticated client compatibility.

## Cursor

Download `longlink-cursor-<tag>.zip` from a GitHub release and extract its contents into `~/.cursor/plugins/local/longlink/`. Keep `.cursor-plugin/plugin.json`, `mcp.json`, and `assets/` inside that folder. For a checkout, copy `ext/cursor/` there instead. Reload Cursor and enable the LongLink MCP server in its plugin and MCP settings. Enterprise administrators may need to allow local plugin imports.

Alternatively, merge the server entry from `ext/cursor/mcp.json` into your existing `.cursor/mcp.json` for one project or `~/.cursor/mcp.json` for your account. Preserve other server entries and use either the plugin or manual configuration, not both. For self-hosting, replace the URL in your copy with `https://your-longlink-host/api/v1/mcp`.

Connect the server and complete LongLink OAuth sign-in, choosing your organization and authorized Solutions. Cursor supports public client registration and PKCE; no static client ID, secret, authorization header, or private Solution endpoint belongs in this package. Reconnect when the 30-day access expires. Ask Cursor to list tools for a selected Solution, then request a read operation with sample data. Review tool arguments before approving any write.

The plugin runs no local commands and adds no skills or rules. Tool descriptions, arguments, and results may contain business or personal data: Cursor receives tool descriptions and results, while LongLink routes calls to the authorized Solution. Review your Cursor plan's data handling and the Solution's behavior. Revoke access in LongLink's Connected apps. Listing resources are the [privacy policy](https://www.longlink.dev/privacy), [terms](https://www.longlink.dev/terms), [support page](https://github.com/xLongLink/longlink/issues), and `ext/cursor/assets/logo.svg`.

Cursor's [plugin reference](https://cursor.com/docs/reference/plugins) defines the package format. A release ZIP is not a marketplace listing; submission, provider review, and live authenticated client verification are separate from package delivery.

## Kimi Code

Download `longlink-kimi-<tag>.zip` from a GitHub release and extract it into a folder containing `kimi.plugin.json`. In a current Kimi Code CLI session, install that folder with `/plugins install /absolute/path/to/longlink-kimi`, then run `/reload`. For a checkout, use the absolute path to `ext/kimi`. The release ZIP's plugin version matches the LongLink release tag.

Run `/plugins info longlink` to inspect the plugin and `/mcp` to check its server. Its runtime name is `plugin-longlink:longlink`. Use `/mcp-config login plugin-longlink:longlink` to authorize in your browser, then choose your LongLink organization and authorized Solutions. Kimi Code supports MCP OAuth; this package contains no tokens, static authorization headers, client secrets, or private Solution URLs. This targets Kimi Code plugins, not the consumer Kimi website or the retired Python CLI.

For self-hosting, replace `mcpServers.longlink.url` in your copy of `kimi.plugin.json` with `https://your-longlink-host/api/v1/mcp` before installing. Kimi Code copies local plugins to its managed directory: reinstall your source folder after changes, then reload. Do not also configure the same server manually in `~/.kimi-code/mcp.json` or project settings.

Ask Kimi Code to list tools from a selected Solution and read sample records. Review arguments before approving writes; avoid broad auto-approval rules. The plugin adds no skills, commands, hooks, local processes, or system-prompt instructions. Kimi receives tool descriptions and results, which may contain personal or business data; LongLink sends arguments to the authorized Solution. Review your Kimi plan's data handling and the Solution's behavior before connecting. Reconnect after the 30-day access expires; LongLink does not issue refresh tokens.

Disable with `/plugins disable longlink` or remove with `/plugins remove longlink`, then reload. Revoke authorization separately in LongLink's Connected apps. See Kimi Code's [plugin reference](https://moonshotai.github.io/kimi-code/en/customization/plugins.html), the [privacy policy](https://www.longlink.dev/privacy), [terms](https://www.longlink.dev/terms), and [support page](https://github.com/xLongLink/longlink/issues). ZIP distribution does not imply marketplace listing or verified authenticated client compatibility.

## Grok Build

Download `longlink-grok-<tag>.zip` from a GitHub release. Extract its contents, including hidden files, and load the folder in the Grok Build Terminal UI:

```bash
unzip "longlink-grok-<tag>.zip" -d longlink-grok
grok --plugin-dir ./longlink-grok
```

Keep `.grok-plugin/plugin.json`, `.mcp.json`, and `assets/` at the extracted folder's root. For a checkout, use `grok --plugin-dir ./ext/grok`. For persistent user installation, place the extracted folder at `~/.grok/plugins/longlink/` and start a new session. The ZIP's manifest version matches the LongLink release tag. This targets Grok Build, not consumer Grok chat.

Open `/mcps` to inspect the plugin's server and press `i` on its entry to authenticate. Complete LongLink sign-in in your browser and choose your organization and authorized Solutions. Grok Build supports OAuth for remote HTTP MCP servers; no static credentials, authorization headers, or private Solution endpoints belong in this package. Use `grok inspect` to check configuration origins if another LongLink server is loaded.

For self-hosting, replace `mcpServers.longlink.url` in your copy of `.mcp.json` with `https://your-longlink-host/api/v1/mcp` and restart. Use either plugin loading or a manual MCP configuration, not both. To connect without the plugin, run `grok mcp add --transport http longlink https://www.longlink.dev/api/v1/mcp`.

Ask Grok Build to list tools for a selected Solution, then read sample records. Review tool arguments before approving writes. The plugin adds no skills, commands, hooks, local processes, or automatic approvals. Grok receives tool descriptions and results, which may contain business or personal data; LongLink routes arguments to the authorized Solution. Review your Grok plan's data handling and the Solution's behavior before connecting. Reconnect after the 30-day authorization expires; LongLink does not issue refresh tokens.

Disable the plugin in `/plugins` or remove its local folder, then restart. Revoke its authorization separately in LongLink's Connected apps. See the [plugin guide](https://docs.grok.com/build/features/skills-plugins-marketplaces), [privacy policy](https://www.longlink.dev/privacy), [terms](https://www.longlink.dev/terms), and [support page](https://github.com/xLongLink/longlink/issues). ZIP delivery does not imply an xAI marketplace listing or verified authenticated client compatibility.

## GitHub Copilot

Download `longlink-copilot-<tag>.zip` from a GitHub release and extract it. The package contains `server.json` for the MCP Registry and `mcp-config.json` for native Copilot configuration. It contains no executable server: LongLink runs the shared remote MCP endpoint. Registry metadata versions match LongLink release tags.

Merge the `longlink` entry from `mcp-config.json` into `~/.copilot/mcp-config.json`, or `$COPILOT_HOME/mcp-config.json` when that variable is set. Preserve other servers. For a shared workspace, merge its `mcpServers` object into workspace-root `.mcp.json` instead. Do not copy `server.json` into a client configuration: its `remotes` format is registry metadata, not a native server entry.

In VS Code, select the Copilot harness and open **Chat: Open Customizations** → **MCP Servers**. Alternatively, add the HTTP URL `https://www.longlink.dev/api/v1/mcp` through that screen and select **Global → Copilot Global**. Authenticate when prompted, complete LongLink sign-in, and choose your organization and authorized Solutions. Organization policy may restrict MCP access. Native configuration uses `mcpServers`; legacy editor-managed `.vscode/mcp.json` uses a different `servers` format.

LongLink supports public client registration and S256 PKCE. No client secret, static authorization header, browser cookie, or private Solution endpoint belongs in the package. For self-hosting, replace the `longlink.url` value in your client configuration with `https://your-longlink-host/api/v1/mcp`. Do not publish private endpoints to the registry. Configure the client where Copilot runs; remote hosts do not automatically share local sign-in state.

Ask Copilot to list tools from a selected Solution and read sample records, then inspect the actual tool call and result. `tools: ["*"]` makes the authorized server's tools available but does not bypass approvals or LongLink permissions. Review arguments before writes. Copilot receives tool descriptions and results, which may contain personal or business data; LongLink routes arguments to the authorized Solution. Review your Copilot plan's data handling. Reconnect when the 30-day grant expires, or revoke it earlier in LongLink's Connected apps. Removing client configuration alone does not revoke authorization.

The registry candidate is `io.github.xLongLink/longlink`. Its metadata follows the [remote server specification](https://modelcontextprotocol.io/registry/remote-servers). Publishing requires verified namespace ownership and a working public endpoint; a remote-only listing needs no npm package. ZIP delivery neither publishes this record nor guarantees inclusion in [GitHub's MCP Registry](https://github.com/mcp). Directory publication and authenticated client verification are separate from package delivery.

See the [Copilot configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration), [privacy policy](https://www.longlink.dev/privacy), [terms](https://www.longlink.dev/terms), and [support page](https://github.com/xLongLink/longlink/issues). This integration is for GitHub Copilot, not Microsoft 365 Copilot.

## Microsoft 365 Copilot

Download and extract `longlink-m365-<tag>.zip`. This is a declarative agent template, not a ready-to-upload app: Microsoft must provision an OAuth configuration before you replace `REPLACE_WITH_OAUTH_CONFIG_ID` in `ai-plugin.json`. The package includes an app manifest, agent instructions, a remote MCP action, PNG icons, and public-client registration metadata. The app version matches the LongLink release; schema versions stay fixed.

This agent reuses the shared MCP endpoint and discovers tools for the signed-in user at runtime. It does not index data into Microsoft Graph or implement the separate read-only federated search/fetch connector. Dynamic discovery avoids publishing private Solution endpoints or a fixed tool list for all organizations.

Use a Microsoft 365 test tenant with Copilot access, custom app upload enabled, and administrator approval as required. Follow Microsoft's [MCP agent guide](https://learn.microsoft.com/en-us/plugins/build-mcp-plugins) with Microsoft 365 Agents Toolkit 6.12.0 or later, or its recommended Work IQ Dev Tools workflow. Use `https://www.longlink.dev/api/v1/mcp` as the server URL.

Register a public OAuth client by posting the included `client-registration.json` to LongLink. Registration creates a client ID, not an access grant; each user still signs in and chooses an organization and authorized Solutions.

```bash
curl --fail-with-body https://www.longlink.dev/api/v1/mcp/register \
  -H 'Content-Type: application/json' \
  --data-binary @client-registration.json
```

Configure static OAuth with the returned `client_id`, scope `mcp`, no client secret, and S256 PKCE enabled. The authorization endpoint is `https://www.longlink.dev/api/v1/mcp/authorize`; the token endpoint is `https://www.longlink.dev/api/v1/mcp/token`. The registered callback must remain `https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect`. LongLink has no refresh tokens; reconnect after the 30-day grant expires. Do not configure a refresh-token grant.

Microsoft's [OAuth guide](https://learn.microsoft.com/en-us/plugins/plugin-authentication-oauth) documents public clients with PKCE. Use tooling that supports a public client without a secret. Do not select Microsoft's dynamic registration option: its [DCR flow currently requires a client secret](https://learn.microsoft.com/en-us/plugins/plugin-authentication-dynamic-client-registration), which LongLink does not issue. If your host requires a secret or refresh tokens, that authentication path is unsupported; do not disable authentication to make it install.

Provision the OAuth configuration in Microsoft's token store and copy its auth config ID into `runtimes[0].auth.reference_id` in `ai-plugin.json`. This is not the LongLink client ID. For MCP registrations, Microsoft documents **Any Teams app** as the app restriction; restrict organization access to your test tenant during development. No tokens, cookies, or client secrets belong in the ZIP. For a separate tenant-owned app, use that app's registered ID in `manifest.json`.

After provisioning, validate all manifests and run app package validation in Microsoft's [Developer Portal](https://dev.teams.microsoft.com/tools/store-validation). From the extracted folder, run `zip -r ../longlink-m365-configured.zip .` and upload the configured app using your tenant's supported custom app process. Open LongLink under Agents in Microsoft 365 Copilot and complete LongLink sign-in. An unresolved auth-config placeholder is not installable configuration.

Ask the agent to list available tools and read sample records from a selected Solution. Verify actual tool results, write confirmation, rejection of unauthorized operations, organization isolation, and revocation before wider rollout. Agent instructions request confirmation before writes; they are not an authorization boundary. LongLink enforces current roles and grant scope. Copilot receives tool descriptions and results, which may include business or personal data. Review Microsoft's tenant data policies and LongLink's [privacy policy](https://www.longlink.dev/privacy) and [terms](https://www.longlink.dev/terms).

For self-hosting, replace the server URL and registration, authorization, and token endpoints with your public HTTPS LongLink host before provisioning. To disconnect, revoke the grant in LongLink's Connected apps and remove the agent from Microsoft 365. Signing out or removing the package alone does not revoke the LongLink grant.

ZIP delivery does not provision a Microsoft tenant, verify authenticated tool calls, or publish a Marketplace listing. Partner Center submission, publisher verification, tenant consent, and certification or review requirements remain separate. See Microsoft's [agent publishing guidance](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/publish) and the [support page](https://github.com/xLongLink/longlink/issues).

## Claude directory submission

A release ZIP is not an approved Anthropic directory listing. Submit the shared remote server as an MCP connector at [Anthropic's developer portal](https://claude.ai/directory/manage), using the universal URL `https://www.longlink.dev/api/v1/mcp`, required OAuth sign-in, and Dynamic Client Registration. Self-hosted installations use custom connectors; do not publish private endpoints or credentials. Submission requires a paid Claude plan and an eligible role.

Use the name LongLink and describe it as tools from authorized LongLink Solutions. Listing materials are this setup page, the [privacy policy](https://www.longlink.dev/privacy), [terms](https://www.longlink.dev/terms), [support page](https://github.com/xLongLink/longlink/issues), and the shared logo in `ext/claude/.claude-plugin/icon.png`. The contact email is `info@longlink.dev` . Supply truthful data-handling answers for the reviewer's selected Solutions; their tools may read or write data. Each exposed tool needs a title and accurate read-only or destructive annotations.

Prepare a dedicated test account with sample data, one authorized organization, two selected deployed Solutions, and another unselected Solution. In both chat and Claude Code, discover tools, read sample records, and perform an explicitly requested permitted update. Confirm that the unselected Solution and another organization cannot be accessed. Remove a Solution from Connected apps and verify its tools disappear and old calls fail; disconnect and verify the token is rejected. Share test access only through Anthropic's requested private channel.

Directory submission and authenticated client verification are outside the ZIP delivery scope of [#1981](https://github.com/xLongLink/longlink/issues/1981). On December 10, 2026, the publishing account's portal blocked submission with “Directory submissions need a paid plan.” Continue with an eligible account, published source, and reviewer sample data; record the submission URL and feedback separately. The Claude Code plugin can be distributed as a ZIP without directory approval. For a separate plugin-bundle submission, select `xLongLink/longlink`, plugin path `ext/claude`, and branch `main`. Include setup and data disclosures in the listing README and run the portal's additional validation before submitting.

A public endpoint check on December 10, 2026 also returned HTTP 404 for `/api/v1/mcp` and its protected-resource metadata. Deploy and route the matching Platform version before live client testing or submission. Anonymous MCP requests must return HTTP 401 with a `WWW-Authenticate` metadata pointer, not an HTML missing-page response.
