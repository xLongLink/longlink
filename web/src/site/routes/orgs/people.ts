import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import People from '@/site/routes/orgs/People.svelte';
import { view } from '@/site/view';
export async function membership(id: string, signal: AbortSignal) {
    const result = await read(`/api/v1/organizations/${id}`, schema.zUserOrganizationMembership, signal);
    if (result.organization.id !== id) throw new Error('Unexpected organization');
    return result;
}

export async function loadPeople(id: string, signal: AbortSignal, hash?: string) {
    const base = `/api/v1/organizations/${id}`;
    const [{ organization, role }, members] = await Promise.all([
        membership(id, signal),
        read(`${base}/members`, schema.zOrganizationMemberAccessResponse.array(), signal)
    ]);
    signal.throwIfAborted();
    const selected = hash?.split('/')[1];
    const member = selected ? members.find(({ user }) => user.id === selected) : hash ? members[0] : undefined;
    return { organization, members, member, role, path: `/orgs/${id}/settings`, base, signal };
}
export async function people(...args: Parameters<typeof loadPeople>) {
    const data = await loadPeople(...args);
    return { ...data, directory: view(People, data) };
}
