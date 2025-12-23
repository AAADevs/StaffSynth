/**
 * MongoDB Encryption Utility
 * 
 * This module provides utilities for MongoDB Client-Side Field Level Encryption (CSFLE).
 * 
 * NOTE: Full CSFLE implementation requires:
 * 1. Encryption keys (stored in AWS KMS, Azure Key Vault, or local keyfile)
 * 2. mongodb-client-encryption package
 * 3. Proper key management setup
 * 
 * This is a placeholder structure that will be fully implemented with proper key management.
 */

import * as crypto from 'crypto';

/**
 * Encryption configuration - to be set up with proper key management
 * In production, use AWS KMS, Azure Key Vault, or MongoDB's Key Management Service
 */
const ENCRYPTION_KEY = process.env.MONGODB_ENCRYPTION_KEY || null; // Placeholder - use proper key management

/**
 * Fields that require encryption in each collection
 */
export const ENCRYPTION_FIELDS = {
  biometricDevices: [
    'adminPassword',
    'passcode',
    'authenticationKey',
    'pushSecret',
    'ipAddress',
    'gatewayIp',
    'pushDeviceId'
  ],
  employees: [
    // PII (if required by compliance)
    // 'firstName', 'lastName', 'email', 'phone',
    'biometricId',
    // Financial data (MUST ENCRYPT)
    'basicSalary',
    'medicalAllowance',
    'transportationAllowance',
    'hourlyRate',
    'monthlySalary',
    'monthlyTaxDeduction'
  ],
  payrollRecords: [
    'basicSalary',
    'medicalAllowance',
    'transportationAllowance',
    'regularPay',
    'overtimePay',
    'grossSalary',
    'taxDeduction',
    'loanDeduction',
    'advanceDeduction',
    'netSalary',
    'totalPay'
  ],
  employeeLoans: [
    'totalAmount',
    'monthlyDeduction',
    'remainingBalance'
  ]
};

/**
 * Simple encryption helper (placeholder - replace with CSFLE)
 * WARNING: This is NOT production-ready. Use MongoDB CSFLE in production.
 */
export function encryptField(value: any): string | null {
  if (value === null || value === undefined) return null;
  
  // TODO: Replace with MongoDB CSFLE
  // For now, this is a placeholder that should be replaced with proper CSFLE
  
  if (!ENCRYPTION_KEY) {
    console.warn('MONGODB_ENCRYPTION_KEY not set - encryption disabled. This is insecure for production!');
    return value; // No encryption - insecure, but allows development
  }
  
  // Simple AES-256-CBC encryption (NOT production-ready)
  // This is temporary until CSFLE is properly configured
  const algorithm = 'aes-256-cbc';
  const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  
  let encrypted = cipher.update(String(value), 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  return `${iv.toString('hex')}:${encrypted}`;
}

/**
 * Simple decryption helper (placeholder - replace with CSFLE)
 * WARNING: This is NOT production-ready. Use MongoDB CSFLE in production.
 */
export function decryptField(encryptedValue: string | null): any {
  if (encryptedValue === null || encryptedValue === undefined) return null;
  
  // TODO: Replace with MongoDB CSFLE
  // For now, this is a placeholder that should be replaced with proper CSFLE
  
  if (!ENCRYPTION_KEY) {
    return encryptedValue; // No decryption needed if encryption is disabled
  }
  
  // Check if value is encrypted (contains ':')
  if (!encryptedValue.includes(':')) {
    return encryptedValue; // Not encrypted, return as-is
  }
  
  try {
    const [ivHex, encrypted] = encryptedValue.split(':');
    const algorithm = 'aes-256-cbc';
    const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
    const iv = Buffer.from(ivHex, 'hex');
    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    // Try to parse as number if it's a numeric value
    const numValue = parseFloat(decrypted);
    return isNaN(numValue) ? decrypted : numValue;
  } catch (error) {
    console.error('Decryption error:', error);
    return encryptedValue; // Return encrypted value if decryption fails
  }
}

/**
 * Check if a field should be encrypted for a given collection
 */
export function shouldEncryptField(collectionName: string, fieldName: string): boolean {
  const fields = ENCRYPTION_FIELDS[collectionName as keyof typeof ENCRYPTION_FIELDS];
  return fields ? fields.includes(fieldName) : false;
}

/**
 * Encrypt document fields based on collection
 */
export function encryptDocument(collectionName: string, document: any): any {
  if (!document || typeof document !== 'object') return document;
  
  const encrypted = { ...document };
  const fieldsToEncrypt = ENCRYPTION_FIELDS[collectionName as keyof typeof ENCRYPTION_FIELDS];
  
  if (fieldsToEncrypt) {
    for (const field of fieldsToEncrypt) {
      if (field in encrypted && encrypted[field] !== null && encrypted[field] !== undefined) {
        encrypted[field] = encryptField(encrypted[field]);
      }
    }
  }
  
  return encrypted;
}

/**
 * Decrypt document fields based on collection
 */
export function decryptDocument(collectionName: string, document: any): any {
  if (!document || typeof document !== 'object') return document;
  
  const decrypted = { ...document };
  const fieldsToDecrypt = ENCRYPTION_FIELDS[collectionName as keyof typeof ENCRYPTION_FIELDS];
  
  if (fieldsToDecrypt) {
    for (const field of fieldsToDecrypt) {
      if (field in decrypted && decrypted[field] !== null && decrypted[field] !== undefined) {
        decrypted[field] = decryptField(decrypted[field]);
      }
    }
  }
  
  return decrypted;
}

