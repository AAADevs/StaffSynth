// User module types

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  workspaceId?: string;
  employeeId?: number | null;
  profileImageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUserDto {
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  workspaceId?: string;
  employeeId?: number;
}

export interface UpdateUserDto {
  email?: string;
  firstName?: string;
  lastName?: string;
  role?: string;
  employeeId?: number;
}

export interface UserWithRoles extends User {
  roles?: Array<{
    id: number;
    name: string;
    description?: string;
  }>;
}

