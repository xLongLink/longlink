# Organizations

Each organization has its own members, Solutions, PostgreSQL database, S3 bucket, and compute space.

## User permissions

| Organization role | What members can do                                            |
| ----------------- | -------------------------------------------------------------- |
| `read`, `write`   | View organization information.                                 |
| `maintain`        | Also invite members, create Solutions, and manage deployments. |
| `admin`           | Also manage member roles and assign Solution access.           |
| `owner`           | Also manage ownership, organization settings, and billing.     |

Assign [Solution roles](solutions.md) separately. An organization role alone does not grant access to Solution operations.
