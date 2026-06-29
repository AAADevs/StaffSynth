import type { Action, Resource } from "@/lib/permissions";

export type PermissionCheck = {
  resource: Resource;
  action: Action;
};

export type PermissionInput = PermissionCheck | `${Resource}:${Action}`;

export function normalizePermission(permission: PermissionInput): string {
  if (typeof permission === "string") return permission;
  return `${permission.resource}:${permission.action}`;
}

export function permissionMatches(permissions: string[], permission: PermissionInput): boolean {
  const required = normalizePermission(permission);
  const [resource] = required.split(":");

  return permissions.includes(required) || permissions.includes(`${resource}:manage`);
}

export function anyPermissionMatches(permissions: string[], required: PermissionInput[]): boolean {
  return required.some((permission) => permissionMatches(permissions, permission));
}

export function allPermissionsMatch(permissions: string[], required: PermissionInput[]): boolean {
  return required.every((permission) => permissionMatches(permissions, permission));
}

