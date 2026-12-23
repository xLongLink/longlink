import { Text } from '@xlonglink/core/ui';

export function ProfileLabel({ name, email }: { name: string; email: string }) {
    return (
        <>
            <Text maxLines={1} size="sm" weight="medium">
                {name}
            </Text>
            <Text maxLines={1} size="xs" tone="muted">
                {email}
            </Text>
        </>
    );
}
