<div align="center">

<img src="resources/workspace.svg" width="820" alt="Code, documents, spreadsheets, design files, audio and video all open in one VSWork window." />

<h1>VSWork</h1>

One editor that can **open and edit any file**.


[![Latest release](https://img.shields.io/github/v/release/xLongLink/longlink)](https://github.com/xLongLink/longlink/releases/latest)
[![Build](https://github.com/xLongLink/longlink/actions/workflows/tests.yml/badge.svg)](https://github.com/xLongLink/longlink/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

</div>

<br >

## Goals

- Keep the familiar VSCode interface.
- Open and edit all the file types.
- Client + Server architecture for remote work

<br >

## Editors

<table width="100%">
  <tr><th width="400" align="left">Engine</th><th width="700" align="left">File type</th></tr>
  <tr><td><a href="https://github.com/microsoft/vscode"><img src="resources/vscode-icon.svg" width="22" align="absmiddle" alt="">&nbsp; VS Code</a></td><td>Code, text, configuration files and notebooks</td></tr>
  <tr><td><a href="https://github.com/storytold/wordcraft"><img src="https://raw.githubusercontent.com/storytold/wordcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.wordcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; WordCraft</a></td><td>Documents</td></tr>
  <tr><td><a href="https://github.com/storytold/gridcraft"><img src="https://raw.githubusercontent.com/storytold/gridcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.gridcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; GridCraft</a></td><td>Spreadsheets</td></tr>
  <tr><td><a href="https://github.com/storytold/deckcraft"><img src="https://raw.githubusercontent.com/storytold/deckcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.deckcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; DeckCraft</a></td><td>Presentations</td></tr>
  <tr><td><a href="https://github.com/storytold/pdfcraft"><img src="https://raw.githubusercontent.com/storytold/pdfcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.pdfcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; PdfCraft</a></td><td>PDFs</td></tr>
  <tr><td><a href="https://github.com/storytold/cadcraft"><img src="https://raw.githubusercontent.com/storytold/cadcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.cadcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; CADCraft</a></td><td>CAD drawings</td></tr>
  <tr><td><a href="https://github.com/storytold/figcraft"><img src="https://raw.githubusercontent.com/storytold/figcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.figcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; FigCraft</a></td><td>Interface design</td></tr>
  <tr><td><a href="https://github.com/storytold/vectorcraft"><img src="https://raw.githubusercontent.com/storytold/vectorcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.vectorcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; VectorCraft</a></td><td>Vector graphics</td></tr>
  <tr><td><a href="https://github.com/storytold/designcraft"><img src="https://raw.githubusercontent.com/storytold/designcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.designcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; DesignCraft</a></td><td>Page layout</td></tr>
  <tr><td><a href="https://github.com/storytold/photocraft"><img src="https://raw.githubusercontent.com/storytold/photocraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.photocraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; PhotoCraft</a></td><td>Images</td></tr>
  <tr><td><a href="https://github.com/storytold/lightcraft"><img src="https://raw.githubusercontent.com/storytold/lightcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.lightcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; LightCraft</a></td><td>RAW photos</td></tr>
  <tr><td><a href="https://github.com/storytold/anicraft"><img src="https://raw.githubusercontent.com/storytold/anicraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.anicraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; AniCraft</a></td><td>Animation</td></tr>
  <tr><td><a href="https://github.com/storytold/effectcraft"><img src="https://raw.githubusercontent.com/storytold/effectcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.effectcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; EffectCraft</a></td><td>Compositing</td></tr>
  <tr><td><a href="https://github.com/storytold/filmcraft"><img src="https://raw.githubusercontent.com/storytold/filmcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.filmcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; FilmCraft</a></td><td>Video</td></tr>
  <tr><td><a href="https://github.com/storytold/soundcraft"><img src="https://raw.githubusercontent.com/storytold/soundcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.soundcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; SoundCraft</a></td><td>Audio</td></tr>
  <tr><td><a href="https://github.com/storytold/materialcraft"><img src="https://raw.githubusercontent.com/storytold/materialcraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.materialcraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; MaterialCraft</a></td><td>Material graphs</td></tr>
  <tr><td><a href="https://github.com/storytold/texturecraft"><img src="https://raw.githubusercontent.com/storytold/texturecraft/main/assets/app-icon/hicolor/256x256/apps/ai.storyteller.texturecraft.png" width="24" height="24" align="absmiddle" alt="">&nbsp; TextureCraft</a></td><td>3D textures</td></tr>
</table>

<br >

## Run on Linux

Install Bun 1.5, Make, Bash, curl, tar and ripgrep. In separate terminals at the repository root, run:

```sh
make ide WORKSPACE=/path/to/project
```

```sh
make editor
```

Open http://127.0.0.1:5173. From Projects, choose **Open Folder** for a browser-local project on supported browsers, or **Connect to Server** to use http://127.0.0.1:8787 with the token printed by the API. `WORKSPACE` defaults to the current directory. Only serve trusted folders. The first browser build downloads the checksum-verified ArtCraft archive.

Each API serves exactly one workspace. For example, run these in separate terminals:

```sh
make ide WORKSPACE=/srv/team-a/project PORT=8787 LIFECYCLE=persistent
make ide WORKSPACE=/srv/team-b/project PORT=8788 LIFECYCLE=persistent
```

Connect to the first address, then use **Switch Project** in the title bar to connect to the second. Projects distinguishes servers by origin, even when folder names match. Switching keeps edits and terminals alive while the page stays open.

Linux enables terminals, Git and process tasks by default. Anyone with the API token can run commands as your user, including outside the workspace. Use `make ide VSWORK_TERMINAL=0` to disable these features.

`make ide` shuts down after 30 seconds without a connected workspace. Use `make ide LIFECYCLE=persistent` to keep it available during the first web build or for remote use. Running the server directly defaults to persistent mode.

`make check`, `make test` and `make build` run both applications' commands. Each app has its own lockfile and works separately. Deploy [web/editor/dist](#vswork-web-client) as static files and run the [API](../../ide/README.md) with Bun. The browser does not start an extension host.

# VSWork web client

The browser client is one Bun project. `src/vs/` mirrors the runtime module paths for Monaco, the workbench and browser workers. `@vswork/` imports resolve through TypeScript aliases. Build tools and tests live in `build/` and `tests/`. Extension manifests and the standalone Monaco distribution manifest are retained for packaging.

The web build installs the ArtCraft editors from a checksum-verified release on each build. The first build requires Bash, curl and tar. The downloaded archive is cached in `web/editor/.build/`. For offline builds set `ARTCRAFT_ARCHIVE` to the absolute path of the release archive. The Rust sources, templates and build tools live in `web/editor/artcraft/`.

Run from `web/editor/` with Bun 1.5:

```sh
bun install --frozen-lockfile
bun run dev
```

Development serves the launcher and workbench from memory on demand. Editing `src/` rebuilds the affected bundles. CSS changes refresh workbench styles in place. Other changes reload clean project frames, keeping the project handles and tokens in the parent tab. Save dirty editors before triggering another reload. Reload the browser manually to update the Projects launcher when projects are open. Failed rebuilds leave the previous bundles available. Set `WEB_PORT` to change the default port.

ArtCraft installs into the development cache on first use. `bun run monaco` packages the standalone editor separately. `bun run extensions check html-language-features-server` checks an individual extension target.

Open `http://127.0.0.1:5173` to see Projects. In browsers with directory access, use **Open Folder** or select a previously opened folder. Browser folders use local file permissions and have no server terminal or Git access. When the browser does not offer directory write access, **Open Folder** loads a read-only copy limited to 128 MiB and 10,000 files. Projects and the workbench follow the browser's light or dark preference by default.

For an API workspace, choose **Connect to Server**, enter the API origin and session token, then click **Connect** to open its workspace. The API must allow the web client's origin. Remote origins require HTTPS. A loopback HTTP origin also works through an SSH tunnel.

Open a file and use **Save** or Ctrl/Cmd+S. If the connection drops, keep the page open and choose **Reconnect** when the API returns. The current draft stays in memory. If the server restarts with a different token, copy any edits before signing in again.

In **Chats**, when [OpenCode is connected](../../ide/README.md#workspace-chats-and-opencode), Enter and the send arrow submit your draft to the agent. **Save note** skips the agent. The editor shows the Git branch used for the conversation. New prompts and replies are shared with everyone who has workspace access. Earlier browser-only messages and drafts stay local. Without OpenCode, Enter saves a message.

Use **Go to Symbol in Workspace** (`Ctrl+T`) for server-side declaration search in JavaScript, TypeScript, Python and Rust files. This matches common declaration patterns in saved files and returns up to 500 matches. Simple extension filters such as `**/*.ts` run on the server before search limits apply.

The command palette includes **VSWork: Disconnect**, **VSWork: Reconnect**, and **VSWork: Connect in New Window**. Click the overlapping windows icon at the bottom left or run **Switch Project** from the command palette to open another workspace or return to a running one. Each open project keeps a workbench in memory, including unsaved changes and live terminals. Save edits before disconnecting or reloading. Projects remembers server origins in local storage; tokens stay in memory. On a server with terminal access enabled:

- Use **Terminal: Create New Terminal** for an interactive shell.
- Use **Terminal → Manage Workspace Processes** to inspect CPU time, memory and exit status, detach or attach a terminal, stop or restart a process, or show an output snapshot. Restart runs the original command from the project root.
- Sign in again in the same browser tab after a reload to restore attached terminals. The tab remembers session IDs. **Kill Terminal** stops the process. Use a persistent API to keep detached tasks running beyond managed idle shutdown.
- Use **Tasks: Run Task** to run configured shell and process tasks. Each starts at the project root. Only approve commands you trust.
- Open a Git repository root and select a file in **Source Control** for a split diff of its changes. Stage the files you want to commit, enter a message, then select **Commit Staged Changes**.
- Right-click a file in Explorer for **Git: File History** or **Git: Blame**.
- Use the Source Control menu for history, local branches, merge, fetch, fast-forward pull and push to `origin`. Configure Git identity and credentials on the server.
- Open a conflicted file to edit it, or right-click to accept the current or incoming version. Review, save and stage the result before committing.

`bun run build` produces a static site in `dist/`. Use `bun run check` and `bun run test` for verification. The API v1 types and browser validators are generated from `ide/protocol.json` by `make contract` at the repository root. No server source is needed to build or run the client.
