import { CardSketch } from '@/components/svg/card';

export function DiskSketch(props: { animate?: boolean }) {
    return (
        <CardSketch {...props} accent="M40 -13l12 -4M40 18l12 -4M40 49l12 -4">
            <ellipse cy="-46" rx="69" ry="23" fill="var(--sketch-graphite)" />
            <path d="M-69 -46V46C-69 77 69 77 69 46V-46M-69 -15C-69 16 69 16 69 -15M-69 16C-69 47 69 47 69 16" />
            <path d="M-53 -18l14 5M-53 13l14 5M-53 44l14 5" />
        </CardSketch>
    );
}
