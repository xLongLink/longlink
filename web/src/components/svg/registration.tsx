import { CardSketch } from '@/components/svg/card';
import { Servers } from '@/components/svg/servers';

export function RegistrationSketch() {
    return (
        <CardSketch accent="M69 5L68 43M50 25L87 23M94 -15L105 -26M77 -22L80 -37">
            <Servers />
            <circle cx="69" cy="24" r="33" fill="#141415" />
        </CardSketch>
    );
}
