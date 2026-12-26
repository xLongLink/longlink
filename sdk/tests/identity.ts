import { SignJWT } from 'jose';
import { settings } from 'longlink';

const secret = crypto.randomUUID();
export const config = settings({
    LONGLINK_ENV: 'production',
    LONGLINK_IDENTITY_SECRET: secret,
    LONGLINK_DATABASE_HOST: 'localhost',
    LONGLINK_DATABASE_PORT: '1',
    LONGLINK_DATABASE_NAME: 'test',
    LONGLINK_DATABASE_USERNAME: 'test',
    LONGLINK_DATABASE_PASSWORD: 'test',
    LONGLINK_DATABASE_SCHEMA: 'test',
    LONGLINK_DATABASE_CERTIFICATE: 'unused',
    LONGLINK_STORAGE_ENDPOINT_URL: 'https://storage.invalid',
    LONGLINK_STORAGE_USERNAME: 'test',
    LONGLINK_STORAGE_PASSWORD: 'test',
    LONGLINK_STORAGE_BUCKET: 'test',
    LONGLINK_STORAGE_PREFIX: 'solutions/test/',
    LONGLINK_STORAGE_REGION: 'us-east-1'
});
export const profile = { name: 'User', email: 'user@example.com', updated_at: '2026-01-01T00:00:00Z' };
export const subject = crypto.randomUUID();

export async function signed(
    path: string,
    catalog: string,
    {
        endpoints,
        guest = false,
        method = 'GET',
        id = subject,
        details = profile
    }: { endpoints: number[]; guest?: boolean; method?: string; id?: string; details?: typeof profile }
) {
    const token = await new SignJWT({ profile: guest ? null : details, access: { catalog, endpoints } })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(guest ? 'anonymous' : id)
        .setAudience('longlink:identity')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode(secret));
    return new Request(`http://localhost${path}`, { method, headers: { 'x-longlink-identity': token } });
}
