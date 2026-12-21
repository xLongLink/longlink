import type { ElementType } from 'react';
import { useOutletContext } from 'react-router';
import type { Guide } from '@/lib/documentation';

const previousAnchors: Partial<Record<string, string>> = {
    'previews-and-downloads': 'file-responses',
    'environment-variables': 'environment',
    'connect-to-the-platform': 'connect',
    'gemini-cli': 'gemini',
    'kimi-code': 'kimi',
    'grok-build': 'grok',
    'github-copilot': 'copilot',
    'microsoft-365-copilot': 'm365',
    'claude-directory-submission': 'claude-review'
};

function Heading({ id, children }: React.ComponentProps<'h2'>) {
    const previous = previousAnchors[id ?? ''];
    return <h2 id={id}>{previous === undefined ? children : <span id={previous}>{children}</span>}</h2>;
}

export default function Article() {
    const {
        guide: { default: Content, id },
        elements
    } = useOutletContext<{ guide: Guide; elements: Record<string, ElementType> }>();
    return (
        <div id={id}>
            <Content components={{ ...elements, h2: Heading }} />
        </div>
    );
}
