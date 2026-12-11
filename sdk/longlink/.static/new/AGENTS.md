<!-- LONGLINK:START -->

LongLink v<version>
CLI: run every command as `uv run longlink <cmd>` (shown below as `longlink ...`).

PRINCIPLES:

- KISS: Choose the simplest correct implementation.
- SRP / Separation of concerns: Keep responsibilities focused and ownership clear.
- High cohesion / Low coupling: Keep related behavior together and reduce unnecessary dependencies.
- YAGNI: Avoid features, abstractions, configuration, and extension points needed only for hypothetical future use.
- DRY: Avoid duplicated knowledge or business rules. AVOID abstractions that only remove superficial code similarity.

STRUCTURE:

```t
├── src/
│   ├── assets/       # Repository static assets (JSON, files, loogs, ...)
│   ├── models/       # SQLModel database tables - One file per model
│   ├── views/        # View (UI) files
│   ├── routes/       # API routes - One file per resource
│   ├── schemas/      # Pydantic schemas - One file per schema
│   ├── services/     # Business logic and integrations - One file per domain or service
│   ├── utils/        # Generic reusable helpers - One file per domain
│   └── envs.py       # Environments
├── tests/            # Project tests
└── main.py           # Entry point
```

RULES:

- USE `ctx.database` to access the database session.
- USE `ctx.storage` to access the storage filesystem.
- USE `longlink.Audit` for Platform-user attribution.
- USE `ctx.user` to access the current user informations
- DO run formatting, linting, type checking, and relevant existing tests.

SERVICES AND UTILS:

- USE `src/services/` for business logic and integrations, with one module per domain or service (`tasks.py`, `mail.py`, `s3.py`).
- USE `src/utils/` for generic reusable helpers (`dates.py`); AVOID business logic, integrations, and catch-all modules.
- REUSE existing modules; keep single-use logic with its caller unless extraction improves clarity.
- IMPORT modules (`from src.services import mail`, `from src.utils import dates`) and call their functions; AVOID re-exports.
- KEEP services and utilities independent of routes and views, with explicit inputs; PREFER functions unless state or resource lifecycles require classes.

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

TESTING:

- DO use Arrange, Act, and Assert sections.
- DO mock external boundaries, not business logic.
- DO use `longlink.testclient.TestClient` for route tests.
- Unless the user explicitly requests tests, DON'T add them.
- DO test observable behavior with clear, deterministic assertions.
- Where practical, PREFER real implementations and explicit dependency boundaries to mocks or global runtime-state changes.

VIEWS:

- PREFER explicit async/await.
- DO add JSDoc to JavaScript functions.
- MINIMIZE comment to the bare minimun.
- DO keep each page simple and standalone.
- DON'T wrap individual table rows in `Card`.
- PREFER `Dialog` for record editing unless inline editing is requested.
- PREFER blank header, right-aligned trailing action columns.
- PREFER icon-only Edit buttons with record-specific accessible labels.
- PREFER table items with a title and muted subtitle.
- AVOID filler; numbers and actions can stay single-line.
- PREFER a paginated `DataGrid` for long or growing datasets; keep plain `Table` for small, bounded summaries.
- DO wrap long grids in `Frame padding="none"` with `DataGridPagination` in the footer; keep headings and filters outside.
- DO use concurrency only for independent operations.
- DO extract components only for meaningful UI boundaries.
- AVOID unnecessary UI microcopy or decorative text elements.
- Each view IDEALLY have one scope and one primary presentation
    - Table view: one table for one dataset.
    - Menu view: one menu for related options or sections.
    - Card view: one card-based presentation for one scope.
- USE the exposed LongLink View components for layout and presentation. Use native HTML for semantics such as forms. Keep custom components for functionality unavailable through the exposed API.
- AVOID duplicated derived state and effects that do not synchronize with external systems.
- DON'T add standalone explanatory, onboarding, or empty-state sentences around the primary content.
- DON'T add decorative containers, redundant labels, or explanatory text that repeats what the interface already makes clear.
- When table rows have leading icons, PREFER `size="md"` and `tile="outline"`.
- FOLLOW a prop-driven component philosophy: configure layout, alignment, spacing, and styling through component props rather than utility classes or custom CSS. Exposed components do not accept `className` or `style`; preserve their default styling.

DOCS:

- USE `longlink migrate` to generate migrations
- USE `longlink docs --help` to lists documentation commands:
- USE `longlink docs group <name>` to browse a component group
- USE `longlink docs build "<idea>"` for implementation outline and relevant APIs
- USE `longlink docs search "<query>"` to find supported components and runtime APIs
- USE `longlink docs component <Name>` to get props, runtime members, and usage guidance

<!-- LONGLINK:END -->
