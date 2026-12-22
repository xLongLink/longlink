import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { FileViewer } from '@/views';

export function RefreshableFile() {
    const client = useQueryClient();
    const [title, setTitle] = useState('Report');

    return (
        <>
            <FileViewer src="/api/report" title={title} />
            <button
                type="button"
                onClick={() => {
                    void client.refetchQueries({ queryKey: ['api', '/api/report'] });
                }}
            >
                Refresh
            </button>
            <button type="button" onClick={() => setTitle('Renamed report')}>
                Rename
            </button>
        </>
    );
}
