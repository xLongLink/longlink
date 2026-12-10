import ViewLayout from './view-layout';
import {
    Box,
    Icon,
    Stack,
    Text,
    Table,
    TableHeader,
    TableBody,
    TableFooter,
    TableRow,
    TableHead,
    TableCell,
    TableCaption
} from '@/components/longlink';

/** Documents Table in LongLink Views. */
export default function TablePage() {
    // Render this component's authored examples in the shared documentation layout.
    return (
        <ViewLayout
            name="Table"
            example={{
                title: 'Projects',
                preview: <TableExample />,
                code: `function Example() {
  const projects = [
    { name: 'Website', team: 'Marketing', owner: 'Alice Chen', status: 'Active', icon: 'globe' },
    { name: 'Mobile app', team: 'Product', owner: 'Sam Rivera', status: 'Draft', icon: 'smartphone' },
    { name: 'Dashboard', team: 'Analytics', owner: 'Jordan Lee', status: 'Active', icon: 'layout-dashboard' }
  ];

  return (
    <Box width="80%">
      <Table aria-label="Projects">
        <TableCaption>Current projects and their status</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Project</TableHead>
            <TableHead scope="col">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((project) => (
            <TableRow key={project.name}>
              <TableCell>
                <Stack direction="horizontal" align="center" gap={2}>
                  <Icon icon={project.icon} size="md" tile="outline" />
                  <Stack gap={0}>
                    <Text weight="medium">{project.name}</Text>
                    <Text size="sm" tone="muted">{project.team} · {project.owner}</Text>
                  </Stack>
                </Stack>
              </TableCell>
              <TableCell>{project.status}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={2}>{projects.length} projects</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </Box>
  );
}`
            }}
        />
    );
}

/** Shows a small table without a data adapter. */
export function TableExample() {
    const projects = [
        { name: 'Website', team: 'Marketing', owner: 'Alice Chen', status: 'Active', icon: 'globe' },
        { name: 'Mobile app', team: 'Product', owner: 'Sam Rivera', status: 'Draft', icon: 'smartphone' },
        { name: 'Dashboard', team: 'Analytics', owner: 'Jordan Lee', status: 'Active', icon: 'layout-dashboard' }
    ] as const;

    // Pair each project with an icon in the shared documentation and catalog preview.
    return (
        <Box width="80%">
            <Table aria-label="Projects">
                <TableCaption>Current projects and their status</TableCaption>
                <TableHeader>
                    <TableRow>
                        <TableHead scope="col">Project</TableHead>
                        <TableHead scope="col">Status</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {projects.map((project) => (
                        <TableRow key={project.name}>
                            <TableCell>
                                <Stack direction="horizontal" align="center" gap={2}>
                                    <Icon icon={project.icon} size="md" tile="outline" />
                                    <Stack gap={0}>
                                        <Text weight="medium">{project.name}</Text>
                                        <Text size="sm" tone="muted">
                                            {project.team} · {project.owner}
                                        </Text>
                                    </Stack>
                                </Stack>
                            </TableCell>
                            <TableCell>{project.status}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
                <TableFooter>
                    <TableRow>
                        <TableCell colSpan={2}>{projects.length} projects</TableCell>
                    </TableRow>
                </TableFooter>
            </Table>
        </Box>
    );
}
