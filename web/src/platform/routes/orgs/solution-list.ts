import { html, LitElement, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';

import { isDeploying, type Solution } from '@/platform/hooks/use-organization-solutions';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import { canAdminister, canMaintain } from '@/platform/permissions';

export type SolutionAction = 'Permissions' | 'Tags' | 'Update' | 'Logs' | 'Delete';
export interface ListModel {
    solutions: readonly Solution[];
    membership: OrganizationContext;
    browse: boolean;
    navigate(href: string): void;
    create(): void;
    visibility(item: Solution): Promise<void>;
    action(kind: SolutionAction, item: Solution): void;
}

class SolutionList extends LitElement {
    static properties = { model: { attribute: false } };
    declare model: ListModel;
    private pending = new Set<string>();

    protected createRenderRoot() {
        return this;
    }

    private follow(event: MouseEvent) {
        if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const link = (event.target as Element).closest('a');
        if (!link) return;
        event.preventDefault();
        this.model.navigate(link.getAttribute('href')!);
    }

    private async visibility(item: Solution) {
        if (this.pending.has(item.id)) return;
        this.pending.add(item.id);
        this.requestUpdate();
        try {
            await this.model.visibility(item);
        } finally {
            this.pending.delete(item.id);
            this.requestUpdate();
        }
    }

    private actions(item: Solution) {
        const { role, tags } = this.model.membership;
        const options: SolutionAction[] = [];
        if (canAdminister(role)) options.push('Permissions');
        options.push('Tags');
        if (item.desired_revision_id && !isDeploying(item)) options.push('Update');
        options.push('Logs', 'Delete');
        return html`<select
            class="cursor-pointer rounded border bg-background px-2 py-1"
            aria-label=${`Actions for ${item.name}`}
            @change=${(event: Event) => {
                const select = event.currentTarget as HTMLSelectElement;
                const action = options.find((option) => option === select.value);
                select.selectedIndex = 0;
                if (action) this.model.action(action, item);
            }}
        >
            <option disabled selected>Actions</option>
            ${options.map((option) => html`<option ?disabled=${option === 'Tags' && !tags}>${option}</option>`)}
        </select>`;
    }

    private table(base: string, maintain: boolean) {
        return html`<div class="overflow-x-auto">
            <table class="w-full text-left">
                <thead>
                    <tr class="border-b text-muted-foreground">
                        <th class="py-2">Name</th>
                        <th class="px-3">Version</th>
                        <th>Visibility</th>
                        ${maintain ? html`<th class="text-right">Actions</th>` : nothing}
                    </tr>
                </thead>
                <tbody>
                    ${repeat(
                        this.model.solutions,
                        (item) => item.id,
                        (item) => {
                            const visibility = item.public ? 'Public' : 'Private';
                            return html`<tr class="border-b">
                                <td class="py-3">
                                    <a class="hover:underline" href=${`${base}/solutions/${item.id}`}>${item.name}</a>
                                    ${item.description ? html`<p class="text-xs text-muted-foreground">${item.description}</p>` : nothing}
                                </td>
                                <td class="px-3">${item.deployed_version || '—'}</td>
                                <td>
                                    ${
                                        maintain
                                            ? html`<button
                                                  role="switch"
                                                  class="flex cursor-pointer items-center gap-2 rounded border px-2 py-1 disabled:opacity-50"
                                                  aria-label=${`Public access for ${item.name}`}
                                                  aria-checked=${String(item.public)}
                                                  ?disabled=${this.pending.has(item.id)}
                                                  @click=${() => this.visibility(item)}
                                              >
                                                  <i
                                                      aria-hidden="true"
                                                      class="codicon codicon-${item.public ? 'globe' : 'lock'}"
                                                  ></i
                                                  >${visibility}
                                              </button>`
                                            : visibility
                                    }
                                </td>
                                ${maintain ? html`<td class="pl-3 text-right">${this.actions(item)}</td>` : nothing}
                            </tr>`;
                        }
                    )}
                </tbody>
            </table>
            ${this.model.solutions.length ? nothing : html`<p class="py-4">No solutions yet.</p>`}
        </div>`;
    }

    private browse(base: string, maintain: boolean) {
        const {
            solutions,
            membership: { tags, activeTag }
        } = this.model;
        if (!tags) return html`<p role="status" aria-label="Loading organization">Loading organization</p>`;
        const visible =
            activeTag?.kind === 'all'
                ? solutions
                : solutions.filter((item) => activeTag && item.tag_ids?.includes(activeTag.id));
        return html`<div class="flex flex-wrap items-start gap-4 border-t pt-3">
            ${
                tags.length > 1
                    ? html`<nav aria-label="Section navigation" class="grid w-48 max-w-full">
                          ${tags.map(
                              (tag, index) =>
                                  html`<a
                                      class="flex min-w-0 items-center gap-2 px-2 py-1 hover:bg-muted aria-[current=page]:bg-(--row-selected)"
                                      aria-current=${tag === activeTag ? 'page' : nothing}
                                      href=${index ? `${base}?tag=${tag.id}` : base}
                                  >
                                      <i
                                          aria-hidden="true"
                                          class="codicon codicon-${tag === activeTag ? 'folder-opened' : 'folder'}"
                                      ></i
                                      ><span class="truncate">${tag.name}</span></a
                                  >`
                          )}
                      </nav>`
                    : nothing
            }
            <div class="min-w-0 flex-[1_1_20rem]">
                ${
                    visible.length
                        ? html`<ul aria-label="Solutions">
                              ${visible.map(
                                  (item) =>
                                      html` <li>
                                          <a
                                              class="flex items-center gap-2 px-2 py-1 hover:bg-muted"
                                              href=${`${base}/solutions/${item.id}`}
                                              title=${item.description || item.name}
                                          >
                                              <i aria-hidden="true" class="codicon codicon-extensions"></i
                                              ><span class="flex-1 truncate">${item.name}</span>
                                              ${item.status === 'running' ? nothing : item.status === 'creating' ? 'Creating' : 'Failed'}
                                          </a>
                                      </li>`
                              )}
                          </ul>`
                        : html`<p>
                              ${!activeTag ? 'No tabs configured' : solutions.length ? 'No solutions in this category.' : 'No solutions yet.'}
                          </p>`
                }
                ${!activeTag && maintain ? html`<a class="underline" href=${`${base}/settings#general`}>Configure tabs</a>` : nothing}
            </div>
        </div>`;
    }

    render() {
        const { browse, membership, create } = this.model;
        const maintain = canMaintain(membership.role);
        const base = `/editor/orgs/${membership.organization.id}`;
        return html`<section class="grid grid-cols-1 gap-4" @click=${this.follow}>
            <div class="flex flex-wrap items-center justify-between gap-3">
                ${browse ? html`<h1 class="text-xl font-semibold">Solutions</h1>` : html`<h2 class="text-lg font-semibold">Solutions</h2>`}
                ${maintain ? html`<button class="cursor-pointer rounded bg-primary px-3 py-2 text-primary-foreground" @click=${create}>New Solution</button>` : nothing}
            </div>
            ${browse ? this.browse(base, maintain) : this.table(base, maintain)}
        </section>`;
    }
}

customElements.define('x-solution-list', SolutionList);
