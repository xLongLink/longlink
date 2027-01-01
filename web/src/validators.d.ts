import type { DiffResult, FileChange, Reply, Workspace, WorkspaceChat } from '@/protocol';

export const editorVersion: number;
export function isDiff(value: unknown): value is DiffResult;
export function isWorkspace(value: unknown): value is Workspace;
export function isReply(value: unknown): value is Reply;
export function isChange(value: unknown): value is FileChange;
export function isChat(value: unknown): value is WorkspaceChat;
