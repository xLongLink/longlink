import ViewLayout from './view-layout';
import ExampleUrlState from './url-state';
import { Tabs } from '@/components/longlink';

/** Documents native tab composition and selection. */
export default function TabsPage() {
    // Describe the installed components without imposing selection policies.
    return (
        <ViewLayout
            name="Tabs"
            example={{
                title: 'Tabs',
                preview: <TabsExample />,
                code: `function Example() {
  return (
    <Tabs id="section" defaultValue="overview" items={[
      { value: 'overview', label: 'Overview', content: <Text>Overview content</Text> },
      { value: 'activity', label: 'Activity', content: <Text>Activity content</Text> }
    ]} />
  );
}`
            }}
        >
            <p>
                In JSX Views, <code>id="section"</code> saves selection as <code>?section=activity</code>. Use a unique{' '}
                <code>id</code> for each control. IDs accept letters, digits, underscores, and hyphens (up to 64
                characters). Default selections omit the parameter. Without an ID, selection stays local or controlled.
                Item values must be nonempty and at most 256 characters. Shared URLs and browser history restore enabled
                tabs; missing or invalid values use <code>defaultValue</code>, then the first enabled item. Controlled
                tabs keep <code>value</code> ownership and receive URL selections through <code>onValueChange</code>.
            </p>
        </ViewLayout>
    );
}

/** Demonstrates independently selectable panels. */
function TabsExample() {
    return (
        <ExampleUrlState keys={['section']}>
            <Tabs
                id="section"
                defaultValue="overview"
                items={[
                    { value: 'overview', label: 'Overview', content: <span>Overview content</span> },
                    { value: 'activity', label: 'Activity', content: <span>Activity content</span> }
                ]}
            />
        </ExampleUrlState>
    );
}
