import { Link } from '@/components/ui/link';

/** Renders the legal notice and company information. */
export default function Impressum() {
    return (
        <>
            <h1 id="impressum">Impressum</h1>

            <h2 id="company">Company</h2>
            <p>LongLink SAGL</p>
            <p>Company registration number (UID): CHE-150.642.313</p>
            <p>Legal form: Limited liability company (Sagl)</p>

            <h2 id="contact">Contact</h2>
            <p>
                Email: <Link href="mailto:info@longlink.dev">info@longlink.dev</Link>
            </p>
        </>
    );
}
