// Input sanitization utilities
import * as crypto from "crypto";

/**
 * Sanitize string input - removes HTML tags, trims whitespace, and escapes special characters
 */
export function sanitizeString(input: string | undefined | null): string {
  if (!input || typeof input !== 'string') return '';
  
  return input
    .trim()
    .replace(/<[^>]*>/g, '') // Remove HTML tags
    .replace(/[<>]/g, '') // Remove remaining angle brackets
    .replace(/javascript:/gi, '') // Remove javascript: protocol
    .replace(/on\w+\s*=/gi, '') // Remove event handlers
    .slice(0, 10000); // Limit length
}

/**
 * Sanitize email - validates and sanitizes email addresses
 */
export function sanitizeEmail(input: string | undefined | null): string {
  if (!input || typeof input !== 'string') return '';
  
  const email = input.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  
  if (!emailRegex.test(email)) {
    throw new Error('Invalid email format');
  }
  
  return email.slice(0, 255); // Limit length
}

/**
 * Sanitize number - ensures value is a valid number
 */
export function sanitizeNumber(input: any): number | null {
  if (input === null || input === undefined) return null;
  const num = typeof input === 'string' ? parseFloat(input) : Number(input);
  return isNaN(num) ? null : num;
}

/**
 * Sanitize integer - ensures value is a valid integer
 */
export function sanitizeInteger(input: any): number | null {
  if (input === null || input === undefined) return null;
  const num = typeof input === 'string' ? parseInt(input, 10) : Math.floor(Number(input));
  return isNaN(num) ? null : num;
}

/**
 * Sanitize boolean - ensures value is a valid boolean
 */
export function sanitizeBoolean(input: any): boolean {
  if (typeof input === 'boolean') return input;
  if (typeof input === 'string') {
    const lower = input.toLowerCase().trim();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }
  return Boolean(input);
}

/**
 * Sanitize URL - validates and sanitizes URLs
 */
export function sanitizeUrl(input: string | undefined | null): string | null {
  if (!input || typeof input !== 'string') return null;
  
  const url = input.trim();
  
  // Basic URL validation
  try {
    const urlObj = new URL(url);
    // Only allow http and https protocols
    if (!['http:', 'https:'].includes(urlObj.protocol)) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/**
 * Sanitize object - recursively sanitizes object properties
 */
export function sanitizeObject<T extends Record<string, any>>(obj: T, allowedKeys?: string[]): Partial<T> {
  if (!obj || typeof obj !== 'object') return {};
  
  const sanitized: any = {};
  
  for (const [key, value] of Object.entries(obj)) {
    // Skip if key not in allowed list
    if (allowedKeys && !allowedKeys.includes(key)) continue;
    
    // Sanitize based on value type
    if (typeof value === 'string') {
      sanitized[key] = sanitizeString(value);
    } else if (typeof value === 'number') {
      sanitized[key] = sanitizeNumber(value);
    } else if (typeof value === 'boolean') {
      sanitized[key] = sanitizeBoolean(value);
    } else if (Array.isArray(value)) {
      sanitized[key] = value.map(item => 
        typeof item === 'string' ? sanitizeString(item) : item
      );
    } else if (value && typeof value === 'object') {
      sanitized[key] = sanitizeObject(value);
    } else {
      sanitized[key] = value;
    }
  }
  
  return sanitized;
}

/**
 * Sanitize text input for display - escapes HTML entities
 */
export function escapeHtml(text: string | undefined | null): string {
  if (!text || typeof text !== 'string') return '';
  
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  
  return text.replace(/[&<>"']/g, (m) => map[m]);
}

/**
 * Generate UUID v4
 */
export function generateUUID(): string {
  return crypto.randomUUID();
}

/**
 * Sanitize MongoDB ObjectId or UUID
 */
export function sanitizeId(input: string | undefined | null): string | null {
  if (!input || typeof input !== 'string') return null;
  
  const id = input.trim();
  
  // UUID format: 8-4-4-4-12 hex characters
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  
  // MongoDB ObjectId format: 24 hex characters
  const objectIdRegex = /^[0-9a-f]{24}$/i;
  
  // Numeric ID (for legacy support)
  const numericRegex = /^\d+$/;
  
  if (uuidRegex.test(id) || objectIdRegex.test(id) || numericRegex.test(id)) {
    return id;
  }
  
  return null;
}

