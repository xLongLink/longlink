import { amber } from '@xlonglink/core/brand';

import { Sketch } from './sketch';

export function LayoutsSketch({ compact = false }: { compact?: boolean }) {
    return (
        <Sketch compact={compact}>
            <path d="M64 19H376V125H64ZM64 44H376M134 44V125M150 57H248V110H150ZM260 57H360V78H260ZM260 89H360V110H260Z" />
            <path stroke={amber} d="M77 58H117M77 73H109M77 88H113M77 103H99M51 19H35V125H51M389 19H405V125H389" />
        </Sketch>
    );
}
