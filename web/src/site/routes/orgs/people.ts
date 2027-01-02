import { html, nothing } from 'lit';
import { createRef } from 'lit/directives/ref.js';

import { read } from '@/lib/api';
import * as schema from '@/lib/generated/platform-api-v1/zod.gen';
import { invitation } from '@/site/dialogs/invitation';
import { message } from '@/site/forms';
import { canAdminister, canMaintain } from '@/site/permissions';

export async function people(id: string, signal: AbortSignal, refresh: () => void) {
    const base = `/api/v1/organizations/${id}`;
    try {
        const [{ role }, members] = await Promise.all([
            read(base, schema.zUserOrganizationMembership, signal),
            read(`${base}/members`, schema.zOrganizationMemberAccessResponse.array(), signal)
        ]);
        const dialog = createRef<HTMLDialogElement>();
        const path = `/orgs/${id}/settings`;
        return html`<div class="flex items-center justify-between pl-3 leading-8 font-medium">
                People
                ${
                    canMaintain(role)
                        ? html`<span
                              ><button
                                  title="Invite member"
                                  aria-label="Invite member"
                                  aria-haspopup="dialog"
                                  @click=${() => dialog.value?.showModal()}
                              >
                                  <i class="codicon codicon-add"></i></button
                          ></span>`
                        : null
                }
            </div>
            ${members.map(({ user }, index) => {
                const hash = `#members/${user.id}`;
                const selected =
                    location.pathname === path &&
                    (location.hash === hash || (index === 0 && ['#members', '#invitations'].includes(location.hash)));
                return html`<a href=${path + hash} aria-current=${selected ? 'page' : nothing} title=${user.email}>
                    <i class="codicon codicon-account" aria-hidden="true"></i
                    ><span class="truncate">${user.name || user.email}</span></a
                >`;
            })}
            ${
                canMaintain(role)
                    ? invitation(dialog, `${base}/invitations`, canAdminister(role), signal, refresh)
                    : null
            }`;
    } catch (error) {
        return html`<p role="alert" class="p-3">${message(error)}</p>
            <button @click=${refresh}>Retry</button>`;
    }
}
