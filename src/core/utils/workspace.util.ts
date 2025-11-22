// Workspace utility functions for tenant isolation

export function getWorkspaceId(req: any): string {
  // Get workspace ID from user, request header, or default
  return req.user?.workspaceId || req.headers["x-workspace-id"] || "default";
}

export function filterByWorkspace<T extends { workspaceId?: string }>(
  items: T[],
  workspaceId: string
): T[] {
  return items.filter((item) => !item.workspaceId || item.workspaceId === workspaceId);
}

export function ensureWorkspaceAccess(
  resourceWorkspaceId: string | undefined,
  userWorkspaceId: string
): void {
  if (resourceWorkspaceId && resourceWorkspaceId !== userWorkspaceId) {
    throw new Error("Access denied: Resource belongs to different workspace");
  }
}

