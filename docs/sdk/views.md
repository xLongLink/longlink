# Views

Declare views in `solution.json` at the project root. Each view needs a unique ID, a title and a page relative to `src/`. Icons use Codicon names.

```json
{
    "icon": "project",
    "views": [{ "id": "projects", "title": "Projects", "icon": "folder", "page": "views/projects.html" }]
}
```

Create `src/views/projects.html`:

```html
<h1>Projects</h1>
<p>Choose a project from the list.</p>
```

The SDK serves view markup as plain text. The editor does not render Solution views.

For live data, set `page` to `api/views/projects`. Register `GET /api/views/projects` in the solution and return HTML as plain text. Escape dynamic values with `Bun.escapeHTML`.
