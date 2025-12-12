/**
 * Secure server-side logger utility
 * Only logs detailed information in development
 * In production, logs are sanitized to prevent information leakage
 */

const isDevelopment = process.env.NODE_ENV === "development";

export const logger = {
  log: (...args: any[]) => {
    if (isDevelopment) {
      console.log(...args);
    }
  },
  error: (message: string, error?: any) => {
    if (isDevelopment) {
      console.error(message, error);
    } else {
      // In production, only log sanitized error messages
      const sanitizedMessage = sanitizeError(message);
      console.error(sanitizedMessage);
    }
  },
  warn: (...args: any[]) => {
    if (isDevelopment) {
      console.warn(...args);
    }
  },
  debug: (...args: any[]) => {
    if (isDevelopment) {
      console.debug(...args);
    }
  },
  info: (...args: any[]) => {
    if (isDevelopment) {
      console.info(...args);
    }
  },
};

/**
 * Sanitizes error messages to prevent information leakage
 * Removes stack traces, file paths, and sensitive data
 */
function sanitizeError(message: string): string {
  // Remove file paths
  let sanitized = message.replace(/\/[^\s]+/g, "[path]");
  
  // Remove stack traces
  sanitized = sanitized.split("\n")[0];
  
  // Remove potential sensitive data patterns
  sanitized = sanitized.replace(/password[=:]\s*\S+/gi, "password=[REDACTED]");
  sanitized = sanitized.replace(/token[=:]\s*\S+/gi, "token=[REDACTED]");
  sanitized = sanitized.replace(/api[_-]?key[=:]\s*\S+/gi, "api_key=[REDACTED]");
  sanitized = sanitized.replace(/secret[=:]\s*\S+/gi, "secret=[REDACTED]");
  
  return sanitized;
}

/**
 * Sanitizes error object for client responses
 * Prevents exposing internal server details
 */
export function sanitizeErrorForClient(error: any): { message: string; status?: number } {
  const status = error.status || error.statusCode || 500;
  
  // In development, show more details
  if (isDevelopment) {
    return {
      message: error.message || "Internal Server Error",
      status,
    };
  }
  
  // In production, only show generic messages for 5xx errors
  if (status >= 500) {
    return {
      message: "An internal server error occurred. Please try again later.",
      status,
    };
  }
  
  // For 4xx errors, show the message but sanitize it
  const message = error.message || "Bad Request";
  return {
    message: sanitizeError(message),
    status,
  };
}

