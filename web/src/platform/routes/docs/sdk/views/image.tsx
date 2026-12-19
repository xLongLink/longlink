import { Image } from '@/views';
import { Box } from '@xlonglink/core';
import ViewLayout from './view-layout';
import photo from '../../../../../../../sdk/python/longlink/.static/new/src/assets/skyline.jpg?inline';

/** Documents scoped images and optional framing in LongLink Views. */
export default function ImagePage() {
    // Show a bundled photo alongside the scoped asset path used by Solutions.
    return (
        <ViewLayout
            name="Image"
            example={{
                title: 'Card photo',
                preview: (
                    <Box width="80%">
                        <Image src={photo} alt="Skyline office towers" ratio={16 / 9} />
                    </Box>
                )
            }}
        />
    );
}
