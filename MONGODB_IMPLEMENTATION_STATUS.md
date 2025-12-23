# MongoDB Schema Implementation Status

## ✅ Completed

### 1. Infrastructure & Utilities
- **Encryption Utilities** (`server/utils/mongodb-encryption.ts`)
  - Created placeholder for MongoDB Client-Side Field Level Encryption (CSFLE)
  - Defined encryption field mappings for all collections
  - Helper functions for encrypt/decrypt operations
  - ⚠️ **Note**: Full CSFLE requires proper key management setup (AWS KMS, Azure Key Vault, or MongoDB Key Management)

- **Immutability Enforcement** (`server/utils/immutable-fields.ts`)
  - Defined immutable fields for all collections
  - Defined immutable-after-set fields
  - Validation utilities to prevent modification of immutable fields

### 2. Attendance Records Schema
- **Enhanced Schema** with production-grade fields:
  - Structured `auditMetadata` with correction history
  - Proper enum validations for `source`, `attendanceStatus`, `stateMachineState`
  - SHA-256 validation for `deviceLogHash`
  - Immutable field enforcement

- **Production Indexes**:
  - Employee attendance within company
  - Daily attendance reports
  - Shift window queries (overnight shifts)
  - State machine queries
  - Source tracking
  - Duplicate prevention (sparse index on `deviceLogHash`)

- **Middleware**:
  - Pre-save hooks to enforce immutability
  - Pre-update hooks to prevent immutable field modifications
  - Integration with `updateAttendanceRecord` method

### 3. Biometric Device Schema
- **Enhanced Schema** with validations:
  - IP address format validation
  - Port range validation (1-65535)
  - Enum validations for connection types, sync modes, status fields
  - Proper defaults and required fields

- **Security Fields** marked for encryption:
  - `adminPassword`, `passcode`, `authenticationKey`
  - `pushSecret`, `pushDeviceId`
  - `ipAddress`, `gatewayIp`

- **Production Indexes**:
  - Device lookup by deviceId and companyId
  - Push device lookup
  - Connection status monitoring
  - Device health monitoring

- **Immutability Enforcement**:
  - Pre-save and pre-update hooks
  - Immutable fields: `id`, `deviceId`, `companyId`, `createdAt`

---

## 🚧 In Progress / Next Steps

### 4. Employee Schema
**Required Updates:**
- Add PII encryption markers (firstName, lastName, email, phone) - if required by compliance
- Add financial data encryption markers (all salary fields)
- Add proper enum validations for `status`, `salaryType`, `currency`
- Add email format validation
- Add immutability enforcement
- Add production indexes

### 5. Payroll Records Schema
**Required Updates:**
- Add financial data encryption markers (ALL monetary fields)
- Add immutability enforcement for calculated fields
- Add audit trail fields (`calculatedAt`, `calculatedBy`, `approvedAt`, `approvedBy`, `paidAt`, `paidBy`)
- Add source reference fields (`sourceAttendanceRecords`, `sourceCalculationMethod`)
- Add proper validations for currency, status, calculation method
- Add production indexes

### 6. Device Sync Logs Schema
**Required Updates:**
- Add structured error details field
- Add sync configuration snapshot
- Add immutability enforcement
- Add production indexes

### 7. Employee Loans Schema
**Required Updates:**
- Add financial data encryption markers
- Add audit trail fields (`createdBy`, `completedAt`, `cancelledAt`, `cancelledBy`)
- Add immutability enforcement
- Add production indexes

### 8. Leave Schema
**Required Updates:**
- Add approval tracking fields (`approvedBy`, `approvedAt`, `rejectedBy`, `rejectedAt`, `rejectionReason`)
- Add immutability enforcement
- Add proper validations

---

## 📋 Remaining Tasks

1. **Complete Schema Updates:**
   - [ ] Employee schema with encryption markers
   - [ ] PayrollRecord schema with financial encryption
   - [ ] DeviceSyncLog schema with error tracking
   - [ ] EmployeeLoan schema with financial encryption
   - [ ] Leave schema with approval tracking

2. **Storage Method Updates:**
   - [ ] Update all update methods to use `validateImmutableFields`
   - [ ] Add encryption/decryption hooks for sensitive fields
   - [ ] Ensure immutability in all CRUD operations

3. **Encryption Setup:**
   - [ ] Configure MongoDB Client-Side Field Level Encryption (CSFLE)
   - [ ] Set up encryption keys (AWS KMS, Azure Key Vault, or MongoDB Key Management)
   - [ ] Replace placeholder encryption with proper CSFLE implementation
   - [ ] Test encryption/decryption flow

4. **Schema Validations:**
   - [ ] Enable MongoDB document validation on all collections
   - [ ] Test validation rules
   - [ ] Handle validation errors gracefully

5. **Testing:**
   - [ ] Test immutable field enforcement
   - [ ] Test encryption/decryption
   - [ ] Test schema validations
   - [ ] Test index performance
   - [ ] Test multi-tenant isolation

---

## 🔐 Encryption Requirements Summary

### **MUST ENCRYPT** (MongoDB CSFLE):

**Biometric Devices:**
- `adminPassword`, `passcode`, `authenticationKey`, `pushSecret`
- `ipAddress`, `gatewayIp`, `pushDeviceId`

**Employees:**
- `basicSalary`, `medicalAllowance`, `transportationAllowance`
- `hourlyRate`, `monthlySalary`, `monthlyTaxDeduction`
- `biometricId` (sensitive identifier)
- `firstName`, `lastName`, `email`, `phone` (PII - if required by compliance)

**Payroll Records:**
- ALL financial fields: `basicSalary`, `medicalAllowance`, `transportationAllowance`
- `regularPay`, `overtimePay`, `grossSalary`, `taxDeduction`
- `loanDeduction`, `advanceDeduction`, `netSalary`, `totalPay`

**Employee Loans:**
- `totalAmount`, `monthlyDeduction`, `remainingBalance`

---

## 📝 Implementation Notes

1. **Immutability Strategy:**
   - Use pre-save and pre-update hooks to enforce immutability
   - Validate immutable fields in storage layer methods
   - Throw errors on immutable field modification attempts

2. **Encryption Strategy:**
   - Use MongoDB Client-Side Field Level Encryption (CSFLE)
   - Encrypt at application level before saving to database
   - Decrypt when reading from database
   - Placeholder implementation allows development without encryption keys

3. **Index Strategy:**
   - Compound indexes for common query patterns
   - Sparse indexes for optional fields
   - Unique indexes for duplicate prevention
   - Multi-tenant isolation via `companyId` in all indexes

4. **Validation Strategy:**
   - Use Mongoose schema validations
   - Use MongoDB document validations (JSON Schema)
   - Validate in storage layer methods
   - Provide clear error messages

---

## 🚀 Migration Steps

1. **Before Migration:**
   - Set up encryption keys (if using CSFLE)
   - Review all immutable field rules
   - Test schema validations in development

2. **During Migration:**
   - Create new indexes in background
   - Enable document validation gradually
   - Monitor for validation errors

3. **After Migration:**
   - Verify all indexes are created
   - Test immutable field enforcement
   - Test encryption/decryption
   - Monitor performance

