# MongoDB Atlas Production Configuration Guide
## StaffSynth Biometric Attendance System

---

## Executive Summary

This document provides production-grade MongoDB Atlas configuration recommendations for the StaffSynth biometric attendance system. The application has specific requirements:

- **High write volume**: Attendance records, device syncs, real-time Change Streams
- **Multi-tenant architecture**: Company-based data isolation
- **Financial data**: Payroll records requiring encryption
- **Real-time requirements**: MongoDB Change Streams for live updates
- **Audit trail**: State machine transitions, attendance history

---

## 1. Cluster Tier Recommendations

### Production Cluster

**Recommended**: M10 or higher (depending on scale)

#### M10 Cluster (Recommended for Medium Scale)
- **Specs**: 2GB RAM, 10GB storage, Shared vCPU
- **Best for**: 
  - < 100,000 attendance records/month
  - < 50 active companies
  - < 10 biometric devices
- **Monthly Cost**: ~$57/month
- **Why**: Provides replica set (required for Change Streams), automatic backups, monitoring

#### M20 Cluster (Recommended for Large Scale)
- **Specs**: 4GB RAM, 20GB storage, Shared vCPU
- **Best for**:
  - 100,000 - 1M attendance records/month
  - 50-200 active companies
  - 10-50 biometric devices
- **Monthly Cost**: ~$120/month
- **Why**: Better performance for concurrent writes, larger working set

#### M30+ Cluster (Enterprise Scale)
- **Specs**: 8GB+ RAM, 40GB+ storage, Dedicated vCPU
- **Best for**:
  - > 1M attendance records/month
  - > 200 companies
  - > 50 biometric devices
- **Monthly Cost**: $250+/month
- **Why**: Dedicated resources, better for high-frequency writes

### Development/Staging Clusters

**Recommended**: M0 (Free) or M2 (Shared)

#### M0 Free Tier
- **Best for**: Development, testing, demos
- **Limitations**: 512MB storage, no backups, no change streams
- **Cost**: Free
- **Note**: Cannot use Change Streams (requires replica set)

#### M2 Shared Cluster
- **Best for**: Staging environment
- **Specs**: Shared resources, 2GB storage
- **Cost**: ~$9/month
- **Why**: Provides replica set for testing Change Streams

### Cluster Configuration

```yaml
Production Cluster:
  - Tier: M10 or M20
  - Cloud Provider: AWS (recommended for global reach)
  - Region: Primary region closest to users
  - Backup Region: Secondary region for DR
  - Replication: 3-node replica set (default)
  - Storage: SSD (always)

Staging Cluster:
  - Tier: M2 Shared
  - Cloud Provider: AWS (same as production)
  - Region: Same as production
  - Replication: 3-node replica set

Development Cluster:
  - Tier: M0 Free (or M2 if Change Streams needed)
  - Cloud Provider: Any
  - Region: Any
  - Replication: Standalone or replica set
```

---

## 2. Environment Separation

### Recommended Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    MongoDB Atlas                        │
├─────────────────────────────────────────────────────────┤
│                                                          │
│  Project: staffsynth-production                         │
│  ├── Cluster: staffsynth-prod (M10/M20)                │
│  │   ├── Database: staffsynth                          │
│  │   └── Collections: attendancerecords, employees...  │
│  │                                                      │
│  ├── Cluster: staffsynth-staging (M2)                  │
│  │   ├── Database: staffsynth                          │
│  │   └── Collections: (same as production)             │
│  │                                                      │
│  └── Cluster: staffsynth-dev (M0/M2)                   │
│      ├── Database: test                                │
│      └── Collections: (same as production)             │
│                                                          │
└─────────────────────────────────────────────────────────┘
```

### Connection String Strategy

**Environment Variables:**

```bash
# Production
MONGODB_URI=mongodb+srv://<username>:<password>@staffsynth-prod.xxxxx.mongodb.net/staffsynth?retryWrites=true&w=majority

# Staging
MONGODB_URI=mongodb+srv://<username>:<password>@staffsynth-staging.xxxxx.mongodb.net/staffsynth?retryWrites=true&w=majority

# Development
MONGODB_URI=mongodb+srv://<username>:<password>@staffsynth-dev.xxxxx.mongodb.net/test?retryWrites=true&w=majority
```

### Database Naming Convention

- **Production**: `staffsynth`
- **Staging**: `staffsynth` (same name, different cluster)
- **Development**: `test` (as per current code)

**Rationale**: Same database name across environments simplifies code, reduces environment-specific logic.

### Data Isolation

**Multi-tenancy**: Use `companyId` field for data isolation (already implemented)

**Collection-level isolation** (optional for enterprise):
- Separate databases per company (only if legal/compliance requires)
- More complex, higher cost

**Recommended**: Field-level isolation with `companyId` (current approach)

---

## 3. Backup and Point-in-Time Recovery (PITR)

### Backup Strategy

#### Production Cluster

**1. Continuous Cloud Backup (Recommended)**
- **Type**: Continuous Cloud Backup
- **Retention**: 30 days
- **Snapshot Frequency**: 6 hours
- **PITR Window**: 24 hours
- **Cost**: ~$10-20/month (depends on storage)

**Configuration**:
```yaml
Cloud Backup:
  - Enabled: Yes
  - Backup Schedule: Continuous
  - Snapshot Frequency: Every 6 hours
  - Point-in-Time Recovery: Enabled (24-hour window)
  - Retention Policy:
    - Daily snapshots: 30 days
    - Weekly snapshots: 8 weeks
    - Monthly snapshots: 12 months
  - Backup Region: Secondary region (for DR)
```

**2. Export Jobs (Optional - for long-term retention)**
- **Frequency**: Weekly full export
- **Storage**: AWS S3 / Google Cloud Storage
- **Retention**: 7 years (for compliance)
- **Format**: BSON or JSON

**Implementation**:
```bash
# Use Atlas Data Lake or manual export
mongodump --uri="$MONGODB_URI" --out=/backups/weekly-$(date +%Y%m%d)
# Upload to S3
aws s3 sync /backups/weekly-* s3://staffsynth-backups/
```

#### Staging/Development

**Snapshot Backup** (Sufficient for non-production):
- **Type**: Cloud Backup (snapshot-based)
- **Frequency**: Daily
- **Retention**: 7 days
- **Cost**: Included in M2 tier

### Backup Testing

**Monthly Backup Restoration Test**:
1. Create test cluster
2. Restore latest backup
3. Verify data integrity
4. Test application connectivity
5. Document results

**Restoration Procedure**:
```bash
# Via Atlas UI:
1. Navigate to Backup → Restore
2. Select backup point
3. Choose restore target (new cluster or existing)
4. Configure restore options
5. Monitor restore progress

# Via API (automated):
curl -X POST "https://cloud.mongodb.com/api/atlas/v1.0/groups/{GROUP_ID}/clusters/{CLUSTER_NAME}/backup/restoreJobs" \
  -H "Content-Type: application/json" \
  -d '{
    "snapshotId": "snapshot-id",
    "delivery": {
      "methodName": "AUTOMATED_RESTORE"
    }
  }'
```

### Disaster Recovery (DR)

**RTO (Recovery Time Objective)**: 1 hour
**RPO (Recovery Point Objective)**: 15 minutes (via PITR)

**DR Plan**:
1. **Primary Region Failure**:
   - Restore to secondary region from latest backup
   - Update connection strings
   - Notify users

2. **Data Corruption**:
   - Use PITR to restore to point before corruption
   - Verify data integrity
   - Resume operations

3. **Accidental Deletion**:
   - Use PITR to restore to point before deletion
   - Verify specific collections/records
   - Resume operations

---

## 4. Database User Roles and Least-Privilege Access

### User Role Structure

#### Production Users

**1. Application User (Primary)**
```yaml
Username: staffsynth-app
Role: readWrite
Database: staffsynth
Description: Primary application service account
Permissions:
  - readWrite on staffsynth database
  - Can read/write all collections
Restrictions:
  - No admin privileges
  - No cluster administration
  - No user management
```

**2. Read-Only User (Analytics/Reporting)**
```yaml
Username: staffsynth-readonly
Role: read
Database: staffsynth
Description: For reporting, analytics, dashboards
Permissions:
  - read on staffsynth database
  - Can read all collections
Restrictions:
  - No write access
  - No schema modifications
```

**3. Backup User**
```yaml
Username: staffsynth-backup
Role: backup (Atlas built-in)
Database: admin
Description: For backup operations
Permissions:
  - backup role (Atlas managed)
  - Can read all databases for backup
Restrictions:
  - No write access
  - No user management
```

**4. Admin User (Emergency Only)**
```yaml
Username: staffsynth-admin
Role: atlasAdmin
Database: admin
Description: Emergency administrative access
Permissions:
  - Full cluster administration
  - User management
  - Database management
Restrictions:
  - Only for emergency use
  - Must use MFA
  - All actions logged
  - Access reviewed monthly
```

#### Staging/Development Users

**Staging**:
- `staffsynth-staging-app`: readWrite on staffsynth database

**Development**:
- `staffsynth-dev-app`: readWrite on test database
- Can use same credentials (development only)

### Custom Roles (Optional - Advanced)

For fine-grained access control:

```javascript
// Custom role: Company-specific access
{
  roleName: "companyDataAccess",
  privileges: [
    {
      resource: {
        db: "staffsynth",
        collection: "attendancerecords"
      },
      actions: ["find", "insert", "update"]
    }
  ],
  // Note: Field-level filtering by companyId is application-level,
  // MongoDB roles don't support document-level filtering
}
```

**Recommendation**: Use application-level filtering by `companyId` (current approach) rather than MongoDB custom roles, as it's simpler and more flexible.

### Access Control Best Practices

1. **Password Policy**:
   - Minimum 16 characters
   - Mix of uppercase, lowercase, numbers, special characters
   - Rotate every 90 days
   - Store in secrets manager (AWS Secrets Manager, HashiCorp Vault)

2. **IP Whitelist**:
   - Production: Whitelist application server IPs only
   - Staging: Whitelist staging server IPs
   - Development: Allow from anywhere (0.0.0.0/0) with strong password

3. **Network Access**:
   - Enable Private Endpoint (VPC Peering) for production
   - Use Private IP addresses (no public internet exposure)
   - Require VPN for administrative access

4. **MFA (Multi-Factor Authentication)**:
   - Enable MFA for all admin users
   - Use authenticator app (Google Authenticator, Authy)

5. **Audit Logging**:
   - Enable Atlas Audit Logging
   - Monitor authentication failures
   - Alert on privilege escalations

---

## 5. Encryption Strategies

### Encryption at Rest

**Status**: Enabled by default in MongoDB Atlas

**Configuration**:
- **Encryption**: WiredTiger encrypted storage
- **Key Management**: Atlas-managed (AWS KMS, Azure Key Vault, or Google Cloud KMS)
- **Algorithm**: AES-256

**For Compliance** (HIPAA, PCI-DSS, GDPR):
- Use Customer-Managed Keys (CMK)
- Store encryption keys in your own KMS
- Full control over key lifecycle

**Implementation**:
```yaml
Encryption at Rest:
  - Enabled: Yes (default)
  - Key Management: Atlas-managed (or Customer-managed for compliance)
  - Encryption Algorithm: AES-256
  - Backup Encryption: Yes (encrypted backups)
```

### Encryption in Transit

**Status**: Enabled by default with TLS/SSL

**Configuration**:
```yaml
Encryption in Transit:
  - TLS/SSL: Required (enforced)
  - Minimum TLS Version: 1.2
  - Certificate Validation: Required
  - Connection String: mongodb+srv:// (SRV record with TLS)
```

**Connection String** (automatically uses TLS):
```
mongodb+srv://username:password@cluster.mongodb.net/database?retryWrites=true&w=majority
```

**Application Configuration**:
```typescript
// In server/db.ts - Already configured correctly
const options = {
  tls: true, // Implicit with mongodb+srv://
  tlsAllowInvalidCertificates: false, // Never allow in production
  // ... other options
};
```

### Client-Side Field Level Encryption (CSFLE)

**Recommended for**: Payroll records, employee PII, financial data

**Fields Requiring Encryption** (from schema design):
- `employees.salary` (basicSalary, medicalAllowance, etc.)
- `payroll_records.*` (all financial fields)
- `employees.email` (optional, if required by compliance)
- `employees.phoneNumber` (optional, if required by compliance)

**Implementation Strategy**:

**Phase 1: Prepare for CSFLE** (Current State)
- Mark fields in schema comments
- Plan key management
- Test with sample data

**Phase 2: Implement CSFLE**
- Create encryption keys in AWS KMS / Azure Key Vault
- Configure CSFLE schema
- Encrypt existing data (migration)
- Update application code

**CSFLE Configuration Example**:
```javascript
// server/utils/mongodb-encryption.ts
import { ClientEncryption } from "mongodb-client-encryption";
import { MongoClient } from "mongodb";
import { AWS } from "@aws-sdk/client-kms";

const kmsProviders = {
  aws: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
};

const encryptionOptions = {
  keyVaultNamespace: "encryption.__keyVault",
  kmsProviders,
};

// Encryption schema for payroll_records
const payrollEncryptionSchema = {
  "staffsynth.payrollrecords": {
    bsonType: "object",
    encryptMetadata: {
      keyId: [/* data key UUID */],
    },
    properties: {
      basicSalary: {
        encrypt: {
          bsonType: "double",
          algorithm: "AEAD_AES_256_CBC_HMAC_SHA_512-Deterministic",
        },
      },
      grossSalary: {
        encrypt: {
          bsonType: "double",
          algorithm: "AEAD_AES_256_CBC_HMAC_SHA_512-Deterministic",
        },
      },
      netSalary: {
        encrypt: {
          bsonType: "double",
          algorithm: "AEAD_AES_256_CBC_HMAC_SHA_512-Deterministic",
        },
      },
      // ... other financial fields
    },
  },
};
```

**Key Management**:
- Use AWS KMS, Azure Key Vault, or Google Cloud KMS
- Store master keys separately from application
- Rotate data encryption keys annually
- Maintain key version history for decryption

**Cost**: ~$1-5/month per encrypted field (KMS API calls)

---

## 6. Monitoring, Alerts, and Performance Thresholds

### Atlas Monitoring

**Enable All Monitoring Features**:
- Real-Time Performance Panel
- Database Profiler
- Query Profiler
- Slow Operations
- Index Usage

### Critical Alerts

#### 1. Connection Alerts

**Alert**: Connection count exceeds threshold
- **Threshold**: > 80% of max connections (M10: 350 connections)
- **Action**: Scale up cluster or optimize connection pooling
- **Notification**: Email + PagerDuty/Slack

**Configuration**:
```yaml
Metric: CONNECTIONS
Operator: IS GREATER THAN
Threshold: 280 (80% of 350)
Units: COUNT
```

#### 2. CPU Utilization

**Alert**: CPU usage exceeds threshold
- **Threshold**: > 80% for 5 minutes
- **Action**: Scale up cluster or optimize queries
- **Notification**: Email + PagerDuty

**Configuration**:
```yaml
Metric: PROCESS_CPU_USER
Operator: IS GREATER THAN
Threshold: 80
Units: PERCENTAGE
Duration: 5 minutes
```

#### 3. Memory Usage

**Alert**: Memory usage exceeds threshold
- **Threshold**: > 90% for 5 minutes
- **Action**: Scale up cluster or optimize working set
- **Notification**: Email

**Configuration**:
```yaml
Metric: EXTRA_INFO_PAGE_FAULTS
Operator: IS GREATER THAN
Threshold: 1000 (per second)
Units: COUNT_PER_SECOND
Duration: 5 minutes
```

#### 4. Disk I/O

**Alert**: Disk I/O latency high
- **Threshold**: > 100ms average latency
- **Action**: Scale up storage or optimize writes
- **Notification**: Email

**Configuration**:
```yaml
Metric: DISK_IO_TIME_MS
Operator: IS GREATER THAN
Threshold: 100
Units: MILLISECONDS
Duration: 10 minutes
```

#### 5. Replication Lag

**Alert**: Replication lag exceeds threshold
- **Threshold**: > 10 seconds
- **Action**: Check network, scale up if needed
- **Notification**: Email + PagerDuty

**Configuration**:
```yaml
Metric: REPLICATION_LAG
Operator: IS GREATER THAN
Threshold: 10
Units: SECONDS
Duration: 5 minutes
```

#### 6. Query Performance

**Alert**: Slow queries detected
- **Threshold**: Queries > 1 second
- **Action**: Review query profiler, add indexes
- **Notification**: Email (daily digest)

**Configuration**:
```yaml
Metric: OPCOUNTERS_CMD
Operator: IS GREATER THAN
Threshold: 1000 (queries/second)
Units: COUNT_PER_SECOND
Duration: 10 minutes
```

#### 7. Storage Usage

**Alert**: Storage approaching limit
- **Threshold**: > 80% of allocated storage
- **Action**: Scale up storage or archive old data
- **Notification**: Email (weekly)

**Configuration**:
```yaml
Metric: DISK_PARTITION_SPACE_USED_DATA
Operator: IS GREATER THAN
Threshold: 80
Units: PERCENTAGE
```

#### 8. Authentication Failures

**Alert**: Multiple authentication failures
- **Threshold**: > 10 failures in 5 minutes
- **Action**: Investigate potential security breach
- **Notification**: Email + PagerDuty (critical)

**Configuration**:
```yaml
Metric: AUTHENTICATION_FAILURES
Operator: IS GREATER THAN
Threshold: 10
Units: COUNT
Duration: 5 minutes
```

### Performance Thresholds

#### Production Cluster (M10)

```yaml
Performance Targets:
  - Connection Pool: < 70% utilization (245/350 connections)
  - CPU Usage: < 70% average
  - Memory Usage: < 80% of allocated RAM
  - Disk I/O Latency: < 50ms average
  - Replication Lag: < 5 seconds
  - Query Latency (p99): < 100ms
  - Write Latency (p99): < 50ms
  - Read Latency (p99): < 20ms
```

#### Scaling Triggers

**Scale Up (M10 → M20)** when:
- CPU > 70% for 1 hour
- Memory > 80% for 1 hour
- Connection count > 280 for 1 hour
- Query latency (p99) > 200ms for 1 hour

**Scale Down** (only if consistently below thresholds):
- CPU < 30% for 1 week
- Memory < 50% for 1 week
- Connection count < 100 for 1 week

### Monitoring Tools Integration

#### 1. Atlas Metrics API
```javascript
// Export metrics to Prometheus/Grafana
const metrics = await fetch('https://cloud.mongodb.com/api/atlas/v1.0/groups/{GROUP_ID}/processes/{HOSTNAME}:{PORT}/measurements', {
  headers: {
    'Authorization': `Bearer ${ATLAS_API_KEY}`
  }
});
```

#### 2. DataDog Integration
- Install MongoDB integration
- Configure Atlas API key
- Set up custom dashboards
- Create alerts

#### 3. New Relic Integration
- Install MongoDB plugin
- Configure connection
- Set up APM
- Create alerts

---

## 7. Security Best Practices

### Network Security

1. **IP Whitelist**:
   - ✅ Production: Whitelist only application server IPs
   - ✅ Use Private Endpoint (VPC Peering) when possible
   - ✅ Rotate IPs when servers change
   - ❌ Never use 0.0.0.0/0 in production

2. **Private Endpoint** (Recommended for Production):
   - Use AWS PrivateLink / Azure Private Link / GCP Private Service Connect
   - No public internet exposure
   - Lower latency
   - Better security
   - Additional cost: ~$7-15/month per endpoint

3. **VPN Access**:
   - Require VPN for administrative access
   - Use corporate VPN or AWS Client VPN
   - Log all VPN connections

### Authentication Security

1. **Password Policy**:
   - Minimum 16 characters
   - Complex passwords (uppercase, lowercase, numbers, symbols)
   - Rotate every 90 days
   - Store in secrets manager (never in code)

2. **MFA**:
   - Enable for all admin users
   - Use authenticator app (TOTP)
   - Backup codes stored securely

3. **API Keys**:
   - Use separate API keys for different services
   - Rotate every 90 days
   - Revoke unused keys immediately
   - Store in secrets manager

### Data Security

1. **Encryption**:
   - ✅ At-rest: Enabled (default)
   - ✅ In-transit: TLS/SSL (default)
   - ⏳ Field-level: Implement CSFLE for financial data

2. **Access Control**:
   - ✅ Least-privilege principle
   - ✅ Separate users for different purposes
   - ✅ Regular access reviews (quarterly)

3. **Audit Logging**:
   - ✅ Enable Atlas Audit Logging
   - ✅ Log authentication events
   - ✅ Log authorization failures
   - ✅ Log data access (optional, for compliance)

4. **Data Classification**:
   - **Public**: None
   - **Internal**: Employee names, departments
   - **Confidential**: Email, phone numbers
   - **Restricted**: Salaries, financial data (requires CSFLE)

### Compliance Considerations

**GDPR** (if serving EU customers):
- Enable audit logging
- Implement data retention policies
- Provide data export capability
- Implement right to deletion

**HIPAA** (if handling health data):
- Use Customer-Managed Keys (CMK)
- Enable comprehensive audit logging
- Sign Business Associate Agreement (BAA) with MongoDB
- Implement field-level encryption for PHI

**PCI-DSS** (if handling payment data):
- Use Customer-Managed Keys (CMK)
- Implement field-level encryption
- Restrict access to payment data
- Regular security audits

---

## 8. Cost Optimization Tips

### Cluster Sizing

1. **Start Small, Scale Up**:
   - Begin with M10, monitor performance
   - Scale up only when metrics indicate need
   - Use Atlas auto-scaling for predictable workloads

2. **Right-Size Storage**:
   - Monitor storage growth
   - Archive old data (attendance > 1 year)
   - Use TTL indexes for logs
   - Compress data where possible

3. **Development/Staging Costs**:
   - Use M0 (free) for development
   - Use M2 for staging (cheaper than production)
   - Auto-pause development clusters during non-business hours (if supported)

### Backup Costs

1. **Optimize Backup Retention**:
   - Production: 30 days (sufficient for most use cases)
   - Staging: 7 days
   - Development: No backups (recreate from production snapshot)

2. **Use Snapshot Backups** (cheaper than continuous):
   - If RPO allows: Use daily snapshots instead of continuous
   - Save ~50% on backup costs
   - Still provides 24-hour PITR window

### Network Costs

1. **Private Endpoint**:
   - Use when possible (better security + performance)
   - Additional cost: ~$7-15/month
   - Worth it for production

2. **Data Transfer**:
   - Minimize cross-region data transfer
   - Use same region for application and database
   - Compress data in application if needed

### Index Optimization

1. **Monitor Index Usage**:
   - Remove unused indexes (saves storage + write performance)
   - Use compound indexes efficiently
   - Review indexes quarterly

2. **Index Storage**:
   - Each index uses storage
   - Monitor index storage usage
   - Remove redundant indexes

### Query Optimization

1. **Reduce Query Latency**:
   - Faster queries = lower resource usage
   - Lower resource usage = can use smaller cluster
   - Use explain() to optimize queries
   - Add indexes for slow queries

2. **Batch Operations**:
   - Use bulk writes instead of individual writes
   - Reduces connection overhead
   - Better performance

### Cost Monitoring

**Set Up Cost Alerts**:
```yaml
Alert: Monthly cost exceeds budget
Threshold: $150/month (for M10)
Notification: Email + Finance team
Action: Review usage, optimize
```

**Monthly Cost Review**:
- Review Atlas billing
- Identify cost drivers
- Optimize based on usage patterns
- Right-size clusters

---

## 9. Deployment Do's and Don'ts

### ✅ Do's

1. **Environment Separation**:
   - ✅ Use separate clusters for dev/staging/prod
   - ✅ Use separate database users per environment
   - ✅ Use different connection strings per environment
   - ✅ Never use production data in development

2. **Connection Management**:
   - ✅ Use connection pooling (mongoose default: 5-10 connections)
   - ✅ Set appropriate timeout values
   - ✅ Handle connection errors gracefully
   - ✅ Monitor connection count

3. **Index Management**:
   - ✅ Create indexes before production deployment
   - ✅ Use background index creation
   - ✅ Monitor index usage
   - ✅ Document index purposes

4. **Change Management**:
   - ✅ Test schema changes in staging first
   - ✅ Use migrations for schema changes
   - ✅ Backup before major changes
   - ✅ Have rollback plan

5. **Monitoring**:
   - ✅ Set up alerts before going live
   - ✅ Monitor key metrics daily
   - ✅ Review slow queries weekly
   - ✅ Review performance monthly

6. **Security**:
   - ✅ Rotate passwords quarterly
   - ✅ Review access logs monthly
   - ✅ Use least-privilege access
   - ✅ Enable audit logging

### ❌ Don'ts

1. **Never Do**:
   - ❌ Don't use production cluster for development
   - ❌ Don't share database credentials in code
   - ❌ Don't disable authentication
   - ❌ Don't use 0.0.0.0/0 IP whitelist in production
   - ❌ Don't ignore alerts
   - ❌ Don't skip backups
   - ❌ Don't delete indexes without testing
   - ❌ Don't run long-running queries without indexes

2. **Avoid**:
   - ❌ Avoid manual database modifications in production
   - ❌ Avoid schema changes without testing
   - ❌ Avoid removing backups prematurely
   - ❌ Avoid scaling down during peak hours
   - ❌ Avoid disabling Change Streams (if using real-time features)

3. **Security Don'ts**:
   - ❌ Don't store passwords in environment files (use secrets manager)
   - ❌ Don't grant admin access unnecessarily
   - ❌ Don't skip MFA for admin users
   - ❌ Don't ignore authentication failures
   - ❌ Don't use weak passwords

---

## 10. Atlas Configuration Checklist

### Pre-Production Checklist

- [ ] **Cluster Configuration**
  - [ ] Cluster tier selected (M10/M20)
  - [ ] Region selected (closest to users)
  - [ ] Replica set configured (3 nodes)
  - [ ] Storage allocated (with 20% headroom)

- [ ] **Network Security**
  - [ ] IP whitelist configured (production IPs only)
  - [ ] Private endpoint configured (optional but recommended)
  - [ ] VPN access set up (for admin access)

- [ ] **Authentication**
  - [ ] Database users created (app, readonly, backup, admin)
  - [ ] Strong passwords set (16+ characters)
  - [ ] MFA enabled for admin users
  - [ ] API keys created (for monitoring/backup)

- [ ] **Backup Configuration**
  - [ ] Cloud backup enabled
  - [ ] PITR enabled (24-hour window)
  - [ ] Backup retention policy set
  - [ ] Backup region configured (secondary region)

- [ ] **Encryption**
  - [ ] Encryption at rest enabled (default)
  - [ ] TLS/SSL enforced (default with mongodb+srv://)
  - [ ] CSFLE planned/implemented (for financial data)

- [ ] **Monitoring & Alerts**
  - [ ] Critical alerts configured (CPU, memory, connections)
  - [ ] Performance alerts configured (latency, replication lag)
  - [ ] Security alerts configured (auth failures)
  - [ ] Notification channels set up (email, PagerDuty)

- [ ] **Indexes**
  - [ ] All production indexes created
  - [ ] Index creation tested in staging
  - [ ] Index usage monitored

- [ ] **Connection Strings**
  - [ ] Production connection string stored in secrets manager
  - [ ] Environment variables configured
  - [ ] Connection pooling configured
  - [ ] Timeout values set appropriately

- [ ] **Change Streams** (if using)
  - [ ] Replica set confirmed (required for Change Streams)
  - [ ] Change Stream listeners tested
  - [ ] Event handling verified

- [ ] **Documentation**
  - [ ] Runbook created (operational procedures)
  - [ ] Disaster recovery plan documented
  - [ ] Access procedures documented
  - [ ] Incident response plan documented

### Post-Deployment Checklist

- [ ] **Monitoring**
  - [ ] Alerts are firing correctly
  - [ ] Metrics are being collected
  - [ ] Performance meets targets
  - [ ] No critical alerts active

- [ ] **Backup Verification**
  - [ ] Backups are running successfully
  - [ ] Backup restoration tested
  - [ ] PITR tested

- [ ] **Performance**
  - [ ] Query latency within targets
  - [ ] Connection pool not exhausted
  - [ ] CPU/memory usage normal
  - [ ] No slow queries detected

- [ ] **Security**
  - [ ] Access logs reviewed
  - [ ] No unauthorized access attempts
  - [ ] Passwords rotated (if applicable)
  - [ ] Audit logs enabled

---

## 11. Migration from Development to Production

### Step-by-Step Migration

1. **Pre-Migration**:
   - [ ] Review and optimize schema
   - [ ] Create all indexes
   - [ ] Test in staging environment
   - [ ] Prepare migration scripts

2. **Data Migration**:
   - [ ] Export data from development
   - [ ] Validate data integrity
   - [ ] Import to production (during maintenance window)
   - [ ] Verify data completeness

3. **Application Migration**:
   - [ ] Update connection strings
   - [ ] Deploy application with production config
   - [ ] Verify connectivity
   - [ ] Test critical operations

4. **Post-Migration**:
   - [ ] Monitor performance
   - [ ] Verify backups
   - [ ] Test disaster recovery
   - [ ] Document lessons learned

### Migration Tools

**Option 1: mongodump/mongorestore**
```bash
# Export from development
mongodump --uri="$DEV_URI" --out=/backup

# Import to production
mongorestore --uri="$PROD_URI" /backup
```

**Option 2: Atlas Live Migration**
- Use Atlas Live Migration service
- Minimizes downtime
- Automatic data sync

**Option 3: Custom Script**
- Write migration script
- Transform data during migration
- Validate data integrity
- More control, more complexity

---

## 12. Recommended Configuration Summary

### Production Cluster

```yaml
Cluster Configuration:
  Tier: M10 (or M20 for larger scale)
  Region: Primary (closest to users)
  Replication: 3-node replica set
  Storage: 20GB (with auto-scaling)
  
Network:
  IP Whitelist: Application server IPs only
  Private Endpoint: Enabled (recommended)
  
Backup:
  Type: Continuous Cloud Backup
  Retention: 30 days
  PITR: 24 hours
  Backup Region: Secondary region
  
Security:
  Encryption at Rest: Enabled (Atlas-managed or CMK)
  Encryption in Transit: TLS/SSL (required)
  Field-Level Encryption: CSFLE for financial data (planned)
  
Users:
  - staffsynth-app: readWrite (application)
  - staffsynth-readonly: read (reporting)
  - staffsynth-backup: backup (Atlas managed)
  - staffsynth-admin: atlasAdmin (emergency only, MFA required)
  
Monitoring:
  Alerts: CPU, Memory, Connections, Replication Lag, Auth Failures
  Notifications: Email + PagerDuty
  Performance Targets: Documented above
```

### Estimated Monthly Costs

**Production (M10)**:
- Cluster: ~$57/month
- Backup (30 days): ~$10-20/month
- Private Endpoint: ~$7-15/month (optional)
- **Total**: ~$74-92/month

**Staging (M2)**:
- Cluster: ~$9/month
- Backup: Included
- **Total**: ~$9/month

**Development (M0)**:
- Cluster: Free
- **Total**: $0/month

**Total Estimated Cost**: ~$83-101/month

---

## 13. Conclusion

This configuration provides:

✅ **High Availability**: Replica set with automatic failover
✅ **Data Protection**: Continuous backups with PITR
✅ **Security**: Encryption, access control, audit logging
✅ **Performance**: Appropriate cluster sizing, indexes, monitoring
✅ **Scalability**: Clear scaling triggers and procedures
✅ **Cost Efficiency**: Right-sized resources, optimized backups
✅ **Compliance Ready**: Audit logging, encryption, access controls

**Next Steps**:
1. Review this configuration with your team
2. Set up production cluster with recommended settings
3. Configure monitoring and alerts
4. Test backup and restore procedures
5. Document operational procedures
6. Schedule regular reviews (quarterly)

---

## Appendix: Quick Reference

### Connection String Format
```
mongodb+srv://<username>:<password>@<cluster>.mongodb.net/<database>?retryWrites=true&w=majority
```

### Environment Variables
```bash
# Production
MONGODB_URI=mongodb+srv://staffsynth-app:****@staffsynth-prod.xxxxx.mongodb.net/staffsynth?retryWrites=true&w=majority
NODE_ENV=production

# Staging
MONGODB_URI=mongodb+srv://staffsynth-staging-app:****@staffsynth-staging.xxxxx.mongodb.net/staffsynth?retryWrites=true&w=majority
NODE_ENV=staging

# Development
MONGODB_URI=mongodb+srv://staffsynth-dev-app:****@staffsynth-dev.xxxxx.mongodb.net/test?retryWrites=true&w=majority
NODE_ENV=development
```

### Useful Atlas API Endpoints
- Metrics: `GET /api/atlas/v1.0/groups/{GROUP_ID}/processes/{HOSTNAME}:{PORT}/measurements`
- Alerts: `GET /api/atlas/v1.0/groups/{GROUP_ID}/alerts`
- Backups: `GET /api/atlas/v1.0/groups/{GROUP_ID}/clusters/{CLUSTER_NAME}/backup/snapshots`

### Support Resources
- Atlas Documentation: https://docs.atlas.mongodb.com/
- MongoDB University: https://university.mongodb.com/
- Atlas Support: Available 24/7 for paid tiers

