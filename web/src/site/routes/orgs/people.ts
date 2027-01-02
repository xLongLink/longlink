import { html, nothing, render } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { createRef } from 'lit/directives/ref.js';

import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { invitation } from '@/site/dialogs/invitation';
import { canAdminister, canMaintain } from '@/site/permissions';

export async function membership(id: string, signal: AbortSignal) {
    const result = await read(`/api/v1/organizations/${id}`, schema.zUserOrganizationMembership, signal);
    if (result.organization.id !== id) throw new Error('Unexpected organization');
    return result;
}

export async function people(id: string, signal: AbortSignal, hash?: string) {
    const base = `/api/v1/organizations/${id}`;
    const [{ organization, role }, members] = await Promise.all([
        membership(id, signal),
        read(`${base}/members`, schema.zOrganizationMemberAccessResponse.array(), signal)
    ]);
    signal.throwIfAborted();
    const selected = hash?.split('/')[1];
    const member = selected ? members.find(({ user }) => user.id === selected) : hash ? members[0] : undefined;
    const host = canMaintain(role) ? document.createElement('div') : null;
    function invite() {
        if (!host || signal.aborted) return;
        const dialog = createRef<HTMLDialogElement>();
        const controller = new AbortController();
        const pending = AbortSignal.any([signal, controller.signal]);
        const content = invitation(dialog, `${base}/invitations`, canAdminister(role), pending);
        render(keyed(controller, content), host);
        dialog.value?.addEventListener('close', () => controller.abort(), { once: true });
        dialog.value?.showModal();
    }
    const path = `/orgs/${id}/settings`;
    const directory = html`<div class="flex items-center justify-between pl-3 leading-8 font-medium">
            People
            ${
                host
                    ? html`<span
                          ><button
                              title="Invite member"
                              aria-label="Invite member"
                              aria-haspopup="dialog"
                              @click=${invite}
                          >
                              <i class="codicon codicon-add"></i></button
                      ></span>`
                    : null
            }
        </div>
        ${members.map((entry) => {
            const { user } = entry;
            return html`<a
                href=${`${path}#members/${user.id}`}
                aria-current=${entry === member ? 'page' : nothing}
                title=${user.email}
            >
                <i class="codicon codicon-account" aria-hidden="true"></i
                ><span class="truncate">${user.name || user.email}</span></a
            >`;
        })}
        ${host}`;
    return { organization, role, member, directory };
}
