import { CardSketch } from '@/components/svg/card';
import { Servers } from '@/components/svg/servers';

export function DeploymentSketch(props: { animate?: boolean; embedded?: boolean }) {
    return (
        <CardSketch {...props} accent="M67 34C54 34 55 17 67 17S79 34 67 34L68 46">
            <Servers />
            <path d="M46 10V-5C46 -38 88 -38 88 -5V10" stroke="#131314" strokeWidth="12" />
            <path d="M46 10V-5C46 -38 88 -38 88 -5V10" strokeWidth="4" />
            <path d="M35 7L99 5 101 58 36 61Z" fill="#181819" />
        </CardSketch>
    );
}
