# VSWork web client

The browser client is one Bun project. `src/vs/` mirrors the runtime module paths for Monaco, the workbench and browser workers. `@vswork/` imports resolve through TypeScript aliases. Build tools and tests live in `build/` and `tests/`. Extension manifests and the standalone Monaco distribution manifest are retained for packaging.

The web build installs the ArtCraft editors from a checksum-verified release on each build. The first build requires Bash, curl and tar. The downloaded archive is cached in `web/.build/`. For offline builds set `ARTCRAFT_ARCHIVE` to the absolute path of the release archive. The Rust sources, templates and build tools live in `web/artcraft/`.

Run from `web/` with Bun 1.5:

```sh
bun install --frozen-lockfile
bun run dev
```

Development serves the launcher and workbench from memory on demand. Editing `src/` rebuilds the affected bundles. CSS changes refresh workbench styles in place. Other changes reload clean project frames, keeping the project handles and tokens in the parent tab. Save dirty editors before triggering another reload. Reload the browser manually to update the Projects launcher when projects are open. Failed rebuilds leave the previous bundles available. Set `WEB_PORT` to change the default port.

ArtCraft installs into the development cache on first use. `bun run monaco` packages the standalone editor separately. `bun run extensions check html-language-features-server` checks an individual extension target.

Open `http://127.0.0.1:5173` to see Projects. In browsers with directory access, use **Open Folder** or select a previously opened folder. Browser folders use local file permissions and have no server terminal or Git access. When the browser does not offer directory write access, **Open Folder** loads a read-only copy limited to 128 MiB and 10,000 files. Projects and the workbench follow the browser's light or dark preference by default.

For an API workspace, choose **Connect to Server**, enter the API origin and session token, then click **Connect** to open its workspace. The API must allow the web client's origin. Remote origins require HTTPS. A loopback HTTP origin also works through an SSH tunnel.

Open a file and use **Save** or Ctrl/Cmd+S. If the connection drops, keep the page open and choose **Reconnect** when the API returns. The current draft stays in memory. If the server restarts with a different token, copy any edits before signing in again.

In **Chats**, when [OpenCode is connected](../api/README.md#workspace-chats-and-opencode), Enter and the send arrow submit your draft to the agent. **Save note** skips the agent. The editor shows the Git branch used for the conversation. New prompts and replies are shared with everyone who has workspace access. Earlier browser-only messages and drafts stay local. Without OpenCode, Enter saves a message.

Use **Go to Symbol in Workspace** (`Ctrl+T`) for server-side declaration search in JavaScript, TypeScript, Python and Rust files. This matches common declaration patterns in saved files and returns up to 500 matches. Simple extension filters such as `**/*.ts` run on the server before search limits apply.

The command palette includes **VSWork: Disconnect**, **VSWork: Reconnect**, and **VSWork: Connect in New Window**. Click the overlapping windows icon at the bottom left or run **Switch Project** from the command palette to open another workspace or return to a running one. Each open project keeps a workbench in memory, including unsaved changes and live terminals. Save edits before disconnecting or reloading. Projects remembers server origins in local storage; tokens stay in memory. On a server with terminal access enabled:

- Use **Terminal: Create New Terminal** for an interactive shell.
- Use **Terminal → Manage Workspace Processes** to inspect CPU time, memory and exit status, detach or attach a terminal, stop or restart a process, or show an output snapshot. Restart runs the original command from the project root.
- Sign in again in the same browser tab after a reload to restore attached terminals. The tab remembers session IDs. **Kill Terminal** stops the process. Use a persistent API to keep detached tasks running beyond managed idle shutdown.
- Use **Tasks: Run Task** to run configured shell and process tasks. Each starts at the project root. Only approve commands you trust.
- Open a Git repository root and select a file in **Source Control** for a unified patch of its saved changes. Stage the files you want to commit, enter a message, then select **Commit Staged Changes**.
- Right-click a file in Explorer for **Git: File History** or **Git: Blame**.
- Use the Source Control menu for history, local branches, merge, fetch, fast-forward pull and push to `origin`. Configure Git identity and credentials on the server.
- Open a conflicted file to edit it, or right-click to accept the current or incoming version. Review, save and stage the result before committing.

`bun run build` produces a static site in `dist/`. Use `bun run check` and `bun run test` for verification. The API v1 types and browser validators are generated from `api/protocol.json` by `make contract` at the repository root. No server source is needed to build or run the client.
