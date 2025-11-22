// Core application constants

export const APP_NAME = "StaffSynth";
export const APP_VERSION = "1.0.0";

// API Constants
export const API_PREFIX = "/api";
export const API_VERSION = "v1";

// Workspace/Tenant Constants
export const DEFAULT_WORKSPACE_ID = "default";

// HTTP Status Codes
export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL_SERVER_ERROR: 500,
} as const;

// Pagination
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// Date Formats
export const DATE_FORMATS = {
  ISO: "YYYY-MM-DD",
  DISPLAY: "MMM DD, YYYY",
  DATETIME: "YYYY-MM-DD HH:mm:ss",
} as const;

