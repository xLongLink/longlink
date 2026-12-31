# LongLink Agent Guide

PRINCIPLES:
- KISS: Choose the simplest correct implementation.
- DO give each file one cohesive responsibility across application code, tooling, configuration and infrastructure.
- DO separate orchestration from implementation and keep domain rules with their owner.
- DO split files when concerns change independently. AVOID splitting by line count or adding forwarding layers.
- High cohesion / Low coupling: Keep related behavior together and reduce unnecessary dependencies.
- YAGNI: Avoid features, abstractions, configuration, and extension points needed only for hypothetical future use.
- DRY: Avoid duplicated knowledge or business rules. AVOID abstractions that only remove superficial similarity.
- Keep it Human: A human will review the code, ensure quality and simplicity 

CI/CD:
- DO keep each component's test triggers, dependencies and checks in one workflow.
- DO reuse component workflows for releases and run independent checks concurrently.
- DO preserve required check names and validate changes across component boundaries.
- DO run commands directly in GitHub Actions. Keep Make targets for local development.
- AVOID duplicating build logic or allocating runners for unnecessary work.

GENERAL RULES:
- DO validate inputs at system boundaries.
- PREFER simple, maintainable, conventional solutions.
- NEVER create new markdown files unless indicated from the user.
- NEVER EVER EVER add any new comment in markdown files, only fix existing one.
- After creating a merge request, DO return the local checkout to its previous branch.
- When duplication improves clarity, PREFER explicit duplication to helpers or shared code.
- When they simplify implementation, PREFER the standard/established library over handwritten implementations.

WORKSPACE EDITOR (`web/editor` and `ide`):
- DO use the installed IDE as the only authority for project files, workspace policy and execution.
- DO keep typing, selection, cursor movement, scrolling, undo, redo and canvas interaction in the browser so input never waits for a network round trip.
- DO keep rendering, accessibility, prompts, keyboard shortcuts and temporary view state in the browser.
- DO translate IDE results into editor ranges, markers, decorations and undoable edits in `web/editor`.
- DO keep filesystem access, revision checks, change detection, reconnect reconciliation, search, indexing and Git in `ide`.
- DO run workspace language analysis, diagnostics, completion, formatting, refactoring and document comparisons in `ide`.
- DO resolve workspace configuration and project dependencies in `ide`; keep display preferences in the browser.
- DO run terminals, tasks and notebook kernels in `ide` with explicit authorization.
- DO put document conversion, media discovery and durable workspace recovery in `ide`.
- DON'T introduce browser filesystem access, a second workspace engine or a browser execution fallback when the IDE disconnects.
- DO keep unsaved edits responsive locally and synchronize versioned snapshots or incremental changes over the authenticated connection.
- DO isolate unsaved documents by client and refresh the snapshot after reconnect or a missing base version.
- DON'T treat synchronization or recovery as permission to save a project file.
- DO discard results for a closed document, superseded version or replaced connection before applying edits.
- DO define shared messages in `ide/protocol.json` and regenerate bindings with `make contract`.
- DO test workspace behavior through the IDE, browser adapters with focused tests and critical interactions against the installed binary.

TESTING:
- BE critical, test what matters.
- DO use Arrange, Act, and Assert sections.
- DO mock external boundaries, not business logic.
- DO test observable behavior with clear, deterministic assertions.
- PREFER real implementations and explicit dependency boundaries to mocks or global runtime-state changes.

PYTHON:
- AVOID renaming imports.
- DO use clear domain names.
- DO FOLLOW the zen of python.
- PREFER single-word Python filenames.
- DO use exceptions for genuine errors.
- DO validate types at system boundaries.
- AVOID unnecessary `try`/`except` blocks.
- PREFER the simplest correct implementation.
- DO group Pydantic fields into commented sections.
- AVOID features needed only for hypothetical future use.
- PREFER idiomatic Python and readability over efficiency.
- DO use `Protocol` for behavioral interfaces and dependency contracts.
- PREFER namespaced module APIs to importing many related functions directly.
- DO represent application state with typed models, enums, or structured objects.
- DO let FastAPI infer response schemas from return types; declare `response_model` only when it differs.
- DO order Pydantic fields within each section from the shortest name to the longest name.
- DO use `collections.abc.Sequence` instead of `list` for read-only query result return types.
- PREFER explicit duplication to a local helper, When duplication makes lifecycle code clearer.
- DO construct class instances in separate, multi-line assignments before invoking their methods.
- DO store asynchronous query results in a named variable before calling `.all()`, `.one_or_none()`.
- DO target Ruff `ALL` through idiomatic code, without new suppressions or lint-only workarounds.
- DO preserve intentional Ruff ignores for `CPY001`, `D100`, and `D104`; do not add copyright notices or module/package docstrings to remove them.
  
TYPESCRIPT:
- AVOID renaming imports.
- PREFER explicit async/await.
- PREFER early returns over nested conditions.
- PREFER namespaced imports for standard libraries.
- DO declare route response schemas.
- DO keep each page simple and standalone.
- AVOID tight coupling or mixed responsibilities.
- DO use concurrency only for independent operations.
- DO clean up timers, listeners, subscriptions, and observers.
- When prop types are shared or complex, DO keep named prop types.
- DO inline simple, single-use prop types and `className` expressions.
- DO run `bun run check`, `bun run typecheck`, and relevant tests in each affected TypeScript package.
- DO use `bun run format` for enforced fixes and `bun lint` to review advisory rules.
- DO keep formatting and stable Bun lint categories aligned in `web` and `sdk`.
- DO scope lint exceptions to the framework or file type that requires them.
- Unless extraction improves reuse, readability, or separation of concerns, PREFER inline logic.
- DO keep each lookup and its immediate existence check together, with the block comment before the lookup.
- AVOID unnecessary cards, duplicated derived state, and effects that do not synchronize with external systems.
- DO return raw domain objects or primitive values without reconstructing response models solely for validation.
- AVOID single-use helpers, unnecessary abstractions, duplicated state, dead code, or complex solutions.

UI/COMPONENTS:
- DO define shared components, styles, themes, and design tokens in `~/Documents/core`.
- DO flag UI workarounds in LongLink, fix the cause in Core, and remove the workaround.
- DO import reusable UI and styling from the public `@xlonglink/core` API.
- DO keep routing, data fetching, submission, and error reporting in LongLink.
- DON'T move application providers, SDK bindings, or sandbox policies into Core.
- Use tailwindcss for styling.
- USE react-error-boundary for errors.
- DO NOT modify ReUI, ShadcnUI, or MapCN components for simplification (`web/src/components/reui`, `web/src/components/shadcn`, `web/src/components/mapcn`).
- ReUI reference: https://reui.io/llms.txt.
- MapCN reference: https://www.mapcn.dev/llms.txt
- ShadcnUI reference: https://ui.shadcn.com/llms.txt.

VIEWS
- DO maintain the explicit Solution JSX exports in `web/src/views/index.ts`.
- DO adapt Core components in `web/src/views` when they need host behavior.
- DO verify generated SDK declarations and existing JSX when changing Core versions.
> Views components follows prop-driven component philosophy: configure layout, alignment, spacing, and styling through component props rather than utility classes or custom CSS. Exposed components do not accept `className` or `style`; preserve their default styling.
- One file, one view
- LongLink exposes shared UI components for `.jsx` Views to use directly.
- Components are expored with parameters so that the views do not have to apply classNames

COMMIT & MERGE

- USE Conventional Commits for commit messages
- CHOSE a type from `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- Optional scopes are `api`, `sdk`, and `web`; omit the scope for cross-area changes.
