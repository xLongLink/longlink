/* global Button, DataGrid, Form, Heading, Input, Stack, useApi, useConfirm, useForm, useState, z */

const schema = z.object({ name: z.string().trim().min(1).max(120) });

function ProjectForm({ project, onClose }) {
    const form = useForm(
        project ? `/api/projects/${project.id}` : "/api/projects",
        {
            method: project ? "PUT" : "POST",
            schema,
            defaultValues: { name: project?.name ?? "" },
            onSuccess: () => (project ? onClose() : form.reset()),
        },
    );

    return (
        <Form form={form}>
            <Input name="name" label="Project name" />
            {form.formState.errors.root && (
                <Text role="alert">{form.formState.errors.root.message}</Text>
            )}
            <Stack direction="horizontal" gap={2}>
                <Button type="submit">
                    {project ? "Save" : "Add project"}
                </Button>
                {project && (
                    <Button type="button" variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                )}
            </Stack>
        </Form>
    );
}

function Actions({ project, onEdit }) {
    const confirm = useConfirm();
    const form = useForm(`/api/projects/${project.id}`, { method: "DELETE" });
    return (
        <Stack direction="horizontal" gap={2}>
            <Button size="sm" variant="outline" onClick={onEdit}>
                Edit
            </Button>
            <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                    confirm({
                        title: `Delete ${project.name}?`,
                        actionLabel: "Delete",
                        actionVariant: "destructive",
                        onAction: async () => await form.submit(),
                    })
                }
            >
                Delete
            </Button>
        </Stack>
    );
}

export default function Projects() {
    const [projects] = useApi("/api/projects");
    const [editing, setEditing] = useState(null);

    return (
        <Stack gap={4} paddingInline={8} paddingBlock={2}>
            <Heading level={1}>Projects</Heading>
            <ProjectForm
                key={editing?.id ?? "create"}
                project={editing}
                onClose={() => setEditing(null)}
            />
            <DataGrid
                data={projects}
                columns={[
                    { key: "name", label: "Name" },
                    {
                        key: "id",
                        label: "Actions",
                        render: (_, project) => (
                            <Actions
                                project={project}
                                onEdit={() => setEditing(project)}
                            />
                        ),
                    },
                ]}
            />
        </Stack>
    );
}
