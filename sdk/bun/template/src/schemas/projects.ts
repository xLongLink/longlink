import { t } from "elysia";

export const ProjectInput = t.Object({
    name: t.String({ pattern: "\\S", maxLength: 120 }),
});
export const Project = t.Object({
    id: t.Integer(),
    ...ProjectInput.properties,
});
export const ProjectId = t.Object({
    id: t.Integer({ minimum: 1, maximum: 2147483647 }),
});
export const Missing = t.Object({ detail: t.String() });
