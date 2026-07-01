type ApiValidationIssue = { path?: (string | number)[]; message?: string };

const FIELD_LABELS: Record<string, string> = {
  employeeId: "Employee ID",
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  password: "Password",
  phone: "Phone",
  departmentId: "Department",
  shiftId: "Shift",
  position: "Position",
  status: "Status",
  biometricId: "Biometric ID",
  basicSalary: "Basic salary",
  hourlyRate: "Hourly rate",
  salaryType: "Salary type",
};

function labelForField(path: (string | number)[] | undefined): string {
  const key = path?.[0];
  if (typeof key !== "string") return "Field";
  return FIELD_LABELS[key] ?? key;
}

export function formatApiValidationErrors(errors: ApiValidationIssue[]): string {
  return errors
    .map((issue) => `${labelForField(issue.path)}: ${issue.message ?? "Invalid value"}`)
    .join(" • ");
}

export async function parseApiErrorResponse(res: Response): Promise<string> {
  if (res.status === 404) {
    return "Could not reach the server. Make sure the PostgreSQL backend is running on port 5000.";
  }

  if (res.status === 401) {
    return "Your session has expired. Please sign in again.";
  }

  if (res.status === 403) {
    try {
      const contentType = res.headers.get("content-type");
      if (contentType?.includes("application/json")) {
        const data = await res.clone().json();
        if (typeof data.message === "string" && data.message.trim()) {
          return data.message;
        }
        if (typeof data.error === "string" && data.error.trim()) {
          return data.error;
        }
      }
    } catch {
      // fall through to generic message
    }
    return "You do not have permission to perform this action.";
  }

  try {
    const contentType = res.headers.get("content-type");
    if (contentType?.includes("application/json")) {
      const data = await res.json();
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        return formatApiValidationErrors(data.errors);
      }
      if (typeof data.message === "string" && data.message.trim()) {
        return data.message;
      }
      if (typeof data.error === "string" && data.error.trim()) {
        return data.error;
      }
    } else {
      const text = await res.text();
      if (text.includes("<!DOCTYPE") || text.includes("<html")) {
        return res.status === 404
          ? "Could not reach the server. Make sure the PostgreSQL backend is running on port 5000."
          : `Server error (${res.status}). Please try again.`;
      }
      if (text.trim()) return text;
    }
  } catch {
    // fall through
  }

  return `Request failed (${res.status} ${res.statusText})`.trim();
}
