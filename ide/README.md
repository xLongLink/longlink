# LongLink IDE workspace server

Install the standalone executable on Linux or macOS (x64 or ARM64):

```sh
curl -fsSL https://longlink.dev/editor/install.sh | sh
```

From a trusted project directory, run `~/.local/bin/longlink-ide .`. Open [the editor](https://longlink.dev/editor), choose **Connect to Server**, leave `http://127.0.0.1:8787` selected and paste the printed session token. Allow local network access if the browser asks. Press Ctrl+C to stop the server.

The installer verifies the release checksum and replaces only `~/.local/bin/longlink-ide`. Rerun it to upgrade. Bun is bundled. Install ripgrep for search and Git for source control. Terminal and Git features currently require Linux.

## Build from source

Run from `ide/` with Bun 1.5:

```sh
bun install --frozen-lockfile
bun run dev /absolute/path/to/project
```

Pass exactly one trusted directory. Run a separate API on a different port or host for each additional workspace. Install `rg` (ripgrep) on the server's `PATH` for search. The API binds to `127.0.0.1:8787` and prints a random session token unless `VSWORK_TOKEN` is set. Anyone with this token can read and edit files in this workspace. Use a strong secret and protect server logs.

`bun run build` produces `dist/server.js`. Run `bun dist/server.js /absolute/path/to/project` to launch the built API. Use `bun run check` and `bun run test` for verification.

## Workspace CLI

The TypeScript CLI and API share the same entry point, build and dependencies. From `ide/`:

```sh
bun run cli serve /absolute/path/to/project --port 8787 --managed
bun run cli health --port 8787
```

Run the health check in another terminal. `--no-terminal` disables terminals, Git and agent execution. The upstream desktop, updater and tunnel commands have been removed.

## Workspace chats and OpenCode

The authenticated `GET /v1/chats` lists workspace conversations. `POST /v1/chats` accepts a `ChatRequest` from `protocol.json`. Use revision zero for a new conversation and the returned revision for each subsequent change. A stale edit or a concurrent request on a busy chat returns HTTP 409. Discover support with `GET /v1/workspace?chats`.

Chats are shared by everyone with the workspace token. SQLite stores history under `$XDG_STATE_HOME/vswork/<workspace-hash>/` (default `~/.local/state/vswork/`), keyed by the canonical workspace path. Keep that directory private and outside the served project. Drafts and messages written before a local chat connects stay in the browser.

On Linux with terminal access enabled, the API checks `opencode service status` when a client requests chat support and again before sending a prompt. If OpenCode V2 is running under the API user, the CLI uses that user's shared service and credentials. Serve a trusted Git repository root with at least one commit. Reopen the project if the service starts after connecting.

```sh
opencode service start
bun run cli serve /absolute/path/to/repository
```

Set `VSWORK_OPENCODE=0` to disable automatic connection. Use `--opencode` or `VSWORK_OPENCODE=1` to allow a private `--standalone` instance when the shared service is stopped. **Anyone with the workspace token can invoke the agent with the API user's privileges when connected.** The configured model may receive repository contents. VSWork does not auto-approve permissions.

The first agent prompt creates a `vswork/<task>` branch and a worktree under the workspace state directory from committed `HEAD`. Follow-ups reuse the worktree and OpenCode session. A worktree separates edits but provides no security sandbox. The API runs `opencode run` with a ten-minute timeout. Responses appear when the command finishes. Deleting a chat leaves the worktree, branch and OpenCode session intact. Use `git worktree list` to locate the checkout, review and commit useful changes there, and use `git worktree remove <path>` when finished.

## Lifecycle

| Setting | Behavior |
| --- | --- |
| `LIFECYCLE=persistent` (default) | The API stays up. Directory watchers close when the last client leaves. |
| `LIFECYCLE=managed` | The API exits after 30 seconds without an open workspace, including after startup. |
| `IDLE_MS` | Override the idle interval in milliseconds. |
| `PORT` | Override the listening port. |
| `WEB_ORIGIN` | Allow this browser origin (default `https://www.longlink.dev`). `make ide` uses `http://127.0.0.1:5173` for development. |
| `VSWORK_TERMINAL=0` | Disable interactive terminals, Git and process execution. Enabled by default on Linux. |
| `VSWORK_GRIDCRAFT` | Absolute path to a trusted Linux `gridcraft-cli` (tested with 0.20.0). Enables server-side spreadsheet import. |

The API runs GridCraft on a private temporary copy of CSV, TSV, XLS, XLSB, XLSM, ODS or SLK files and returns XLSX bytes. The original stays unchanged; use Save As to keep edits. The converter runs as the API user with a 10-second timeout. The temporary directory is not a security sandbox. Only enable it for trusted files. Without this setting, spreadsheet import is unavailable. Native XLSX files still open directly.

Clients on the same endpoint share one workspace. Switching projects keeps the connection open. Use SIGTERM or SIGINT to stop the API. A persistent server can be run by a user service manager.

**Terminal access grants full command execution as the API user, including outside the workspace.** Anyone with the token can also read retained output and control all workspace sessions. Only enable it for trusted clients.

The API keeps up to 32 sessions in memory, evicting finished sessions first. Each retains the latest 128 KiB of PTY output. Sessions survive browser disconnects when requested. The API loses sessions on shutdown, including managed idle shutdown. Use `LIFECYCLE=persistent` for long-running jobs. Stop and restart terminate the PTY process group; separately daemonized processes can outlive it.

For remote use, keep the listener on loopback and forward the port over SSH. For a self-hosted editor, set `WEB_ORIGIN` to the trusted web client's origin.

## Linux container

From `ide/`, build with `docker build -t vswork-api .`. Run `docker run --rm --network host --user "$(id -u):$(id -g)" -v "$PWD:/workspace" vswork-api` from the project directory. Host networking keeps the loopback listener accessible on Linux. The bind mount grants write access to the project.

## Protocol v1

- `GET /v1/health` returns public liveness information.
- `GET /v1/workspace` requires `Authorization: Bearer <token>` and returns the workspace name, capabilities and status (`running` with connected clients, `idle` otherwise). The legacy `/v1/workspaces` endpoint wraps this object in a one-element array.
- Connect to `/v1/workspace` over WebSocket. Send `{"workspace":"project","token":"..."}` within five seconds. The first reply lists the root.
- If the root listing includes `refreshLimit`, send `{"op":"refresh","paths":["src","tests"]}` to restore directory watches after reconnecting. Send at most `refreshLimit` paths per request. `listings` contains child names in request order, with `null` for missing directories and `[]` for empty ones. Older servers support individual `list` requests.
- Send one JSON operation at a time. `list` and `read` take a relative `path` with `/` separators. `save` also requires `text` and the `revision` returned by `read`. A stale revision returns an error.
- Request `/v1/workspace?sessions&compactReads` during discovery. When `compactReads` is true, `revision` returns just the file revision, and Git requests for `diff`, `staged`, `history` or `blame` can set `outputOnly: true` to skip repository status and receive only `output`. File searches can include `fuzzy` for a case-insensitive subsequence match on relative paths before the result limit.
- `stat`, `bytes`, `write`, `mkdir`, `rename` and `delete` implement the workbench file provider. Binary data uses base64. Supply a null revision to create a new file. Directories must be empty before deletion.
- `search` lists files or searches contents when `pattern` is provided. The API uses ripgrep and reports zero-based UTF-16 positions.
- `status`, `stage` and `unstage` use the server's Git executable when terminal access is enabled. Open the repository root as the workspace. `stage` and `unstage` take a literal file path.
- Send `{"op":"git","action":"diff","path":"note.txt"}` for a working-tree patch. Use `staged` for the index, `blame` for line attribution and `history` for up to 100 commits. The response includes `changes`, the current `branch` and optional text `output`. Each Git command has a 30-second timeout and a 4 MiB output limit.
- Use an empty `path` for repository operations. `commit` takes the message in `value`. `create`, `switch`, `merge` and `deleteBranch` take a local branch name in `value`. `branches` lists local branches. `fetch`, `pull` (fast-forward only) and `push` (HEAD to origin, setting upstream) use server credentials without interactive prompts.
- Include `branchChoices` in the discovery query. If advertised, `{"op":"git","action":"branchChoices","path":""}` returns newline-separated local branches other than the current branch in `output`, without scanning working tree status.
- Include `gitSnapshots` in the discovery query. If advertised, Git actions `head` and `index` return the committed and staged file text respectively in `output`.
- `discard` restores a tracked file from the index. `ours` and `theirs` check out one side of a conflict for review before staging.
- The server sends `{ "changed": "note.txt", "deleted": false }` notifications independently of replies for up to 512 listed directories per API.
- If enabled, `/v1/terminal` accepts the same credentials with an optional command argument array. Send JSON input and resize messages, and consume binary output frames. Normal closure reports the process exit code in the close reason.
- Request `/v1/workspace?sessions` during discovery. When the response advertises `sessions`, include a fresh UUID in `session` on terminal creation. To reattach, send the same credentials and UUID with `resume: true` and omit `command`. Only one connection can attach at a time. The API replays retained bytes before live output. Close with code `4001` to terminate. Without a UUID the session ends when the socket closes.
- Send `{"op":"processes","path":""}` over the authenticated workspace socket to list sessions, including the process ID, attachment state, start timestamp in Unix milliseconds and exit code. Linux reports resident memory and cumulative CPU time for the process leader when available.
- Add `id` and `action` (`output`, `stop` or `restart`) to inspect output or control a session. Restart runs the original command from the workspace root, detached, under the same session ID.

`protocol.json` defines the wire types. Run `make contract` from the repository root to regenerate the API and web declarations and the standalone browser validators. In a standalone API checkout, `bun run contract` regenerates only `src/protocol.d.ts`.

The workbench file limit is 16 MiB. The text-only `read` and `save` operations accept UTF-8 files up to 1 MiB. The API skips symlinks and rejects parent traversal. Writes replace files by rename, retaining ordinary permission bits. Use trusted directories only: API processes run as the server user and do not provide OS sandboxing or protection against concurrent filesystem manipulation.
