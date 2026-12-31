import type { FileChange, Reply, Workspace, WorkspaceChat } from './protocol';

export const editorVersion: number;
export function isWorkspace(value: unknown): value is Workspace;
export function isReply(value: unknown): value is Reply;
export function isChange(value: unknown): value is FileChange;
export function isChat(value: unknown): value is WorkspaceChat;
