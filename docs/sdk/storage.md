# Storage

Solutions use local files in development and S3 when deployed.

## Write a file

Use `storage` in a route handler. Import `t` from `elysia` in your route module.

```typescript
app.post(
    '/api/reports',
    async ({ storage }) => {
        const data = new TextEncoder().encode('hello');
        await storage.write('reports/example.txt', data);
        return { ok: true };
    },
    { response: t.Object({ ok: t.Boolean() }) }
);
```

Use `await storage.exists(path)` to check for a file and `await storage.read(path)` to read its bytes.
`await storage.delete(path)` succeeds even if the file is already missing.

## Previews and downloads

Use `storage.open()` to stream a file without loading it all into memory. Set the PDF content type and handle missing files explicitly.

```typescript
app.get(
    '/api/reports/latest',
    async ({ storage, status }) => {
        try {
            const pdf = await storage.open('reports/latest.pdf');
            return new Response(pdf, { headers: { 'Content-Type': 'application/pdf' } });
        } catch (error) {
            if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
                return status(404, 'Report not found');
            }
            throw error;
        }
    },
    { response: { 200: t.Any(), 404: t.String() } }
);
```
