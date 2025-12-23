# MongoDB Atlas Production Deployment Checklist
## Quick Reference Guide

---

## Pre-Deployment Checklist

### 1. Cluster Setup
- [ ] Cluster tier selected (M10 for medium, M20 for large scale)
- [ ] Region selected (closest to application users)
- [ ] Replica set configured (3 nodes, default)
- [ ] Storage allocated (with 20% headroom for growth)
- [ ] Cluster name set (e.g., `staffsynth-prod`)

### 2. Network Security
- [ ] IP whitelist configured (application server IPs only)
- [ ] Private endpoint configured (recommended for production)
- [ ] VPN access set up (for administrative access)
- [ ] Network peering configured (if using private endpoint)

### 3. Database Users
- [ ] `staffsynth-app` user created (readWrite role)
- [ ] `staffsynth-readonly` user created (read role)
- [ ] `staffsynth-backup` user created (backup role)
- [ ] `staffsynth-admin` user created (atlasAdmin, MFA enabled)
- [ ] Strong passwords set (16+ characters, complex)
- [ ] Passwords stored in secrets manager (not in code)

### 4. Backup Configuration
- [ ] Cloud backup enabled
- [ ] Backup type: Continuous (or Snapshot if cost-sensitive)
- [ ] PITR enabled (24-hour window)
- [ ] Retention policy set (30 days recommended)
- [ ] Backup region configured (secondary region for DR)

### 5. Encryption
- [ ] Encryption at rest: Enabled (default)
- [ ] Encryption at rest: Customer-Managed Keys (if compliance required)
- [ ] TLS/SSL: Enforced (default with mongodb+srv://)
- [ ] Field-level encryption: Planned/Implemented (for financial data)

### 6. Monitoring & Alerts
- [ ] CPU alert configured (> 80% for 5 min)
- [ ] Memory alert configured (> 90% for 5 min)
- [ ] Connection alert configured (> 80% of max)
- [ ] Replication lag alert configured (> 10 seconds)
- [ ] Authentication failure alert configured (> 10 failures)
- [ ] Notification channels configured (email, PagerDuty/Slack)

### 7. Indexes
- [ ] All production indexes created (run `create-mongodb-indexes.ts`)
- [ ] Index creation verified in staging
- [ ] Index usage monitored

### 8. Connection Configuration
- [ ] Connection string generated
- [ ] Connection string stored in secrets manager
- [ ] Environment variables configured
- [ ] Connection pooling configured (mongoose default: 5-10)
- [ ] Timeout values set appropriately

### 9. Change Streams (if using)
- [ ] Replica set confirmed (required)
- [ ] Change Stream listeners tested
- [ ] Event handling verified

---

## Deployment Steps

### Step 1: Create Cluster
1. Log into MongoDB Atlas
2. Create new project: `staffsynth-production`
3. Create cluster: M10/M20 tier
4. Select region (closest to users)
5. Configure cluster name: `staffsynth-prod`
6. Wait for cluster to provision (~5-10 minutes)

### Step 2: Configure Network
1. Navigate to Network Access
2. Add IP addresses (application servers only)
3. Enable Private Endpoint (if using)
4. Configure VPC peering (if using private endpoint)

### Step 3: Create Database Users
1. Navigate to Database Access
2. Create users:
   - `staffsynth-app` (readWrite, staffsynth database)
   - `staffsynth-readonly` (read, staffsynth database)
   - `staffsynth-backup` (backup role, admin database)
   - `staffsynth-admin` (atlasAdmin, MFA required)
3. Set strong passwords
4. Store passwords in secrets manager

### Step 4: Configure Backups
1. Navigate to Backup
2. Enable Cloud Backup
3. Select backup type: Continuous
4. Set retention: 30 days
5. Enable PITR: 24 hours
6. Configure backup region (secondary region)

### Step 5: Configure Monitoring
1. Navigate to Alerts
2. Configure critical alerts (see monitoring section)
3. Set notification channels
4. Test alerts

### Step 6: Create Indexes
1. Connect to cluster
2. Run index creation script:
   ```bash
   npx tsx server/scripts/create-mongodb-indexes.ts
   ```
3. Verify all indexes created
4. Monitor index usage

### Step 7: Update Connection String
1. Get connection string from Atlas
2. Format: `mongodb+srv://<username>:<password>@<cluster>.mongodb.net/staffsynth?retryWrites=true&w=majority`
3. Store in secrets manager (AWS Secrets Manager, etc.)
4. Update application environment variables

### Step 8: Test Connection
1. Test connection from application
2. Verify Change Streams work (if using)
3. Test read/write operations
4. Verify backups are running

---

## Post-Deployment Verification

### Immediate Checks (Within 1 hour)
- [ ] Application connects successfully
- [ ] No connection errors in logs
- [ ] Basic CRUD operations work
- [ ] Change Streams initialized (if using)
- [ ] Alerts are configured and working
- [ ] Backups are running

### Performance Checks (Within 24 hours)
- [ ] CPU usage < 70%
- [ ] Memory usage < 80%
- [ ] Connection count < 70% of max
- [ ] Query latency (p99) < 100ms
- [ ] No slow queries detected
- [ ] Replication lag < 5 seconds

### Security Checks (Within 1 week)
- [ ] Access logs reviewed
- [ ] No unauthorized access attempts
- [ ] All users have appropriate roles
- [ ] MFA enabled for admin users
- [ ] IP whitelist is correct
- [ ] Audit logging enabled (if compliance required)

---

## Monthly Maintenance Tasks

### Week 1: Performance Review
- [ ] Review slow queries
- [ ] Analyze index usage
- [ ] Optimize queries if needed
- [ ] Review connection pool usage

### Week 2: Security Review
- [ ] Review access logs
- [ ] Rotate passwords (if 90 days elapsed)
- [ ] Review user permissions
- [ ] Check for unused API keys

### Week 3: Backup Verification
- [ ] Test backup restoration
- [ ] Verify backup retention
- [ ] Review backup costs
- [ ] Document restoration procedures

### Week 4: Cost Review
- [ ] Review Atlas billing
- [ ] Identify cost drivers
- [ ] Optimize if needed
- [ ] Plan for scaling

---

## Emergency Procedures

### Cluster Unavailable
1. Check Atlas status page
2. Check cluster status in Atlas UI
3. Verify network connectivity
4. Check IP whitelist
5. Contact Atlas support if needed

### High CPU/Memory
1. Check slow queries
2. Review index usage
3. Scale up cluster if needed
4. Optimize queries
5. Consider archiving old data

### Data Corruption
1. Stop application writes immediately
2. Identify corruption scope
3. Use PITR to restore to point before corruption
4. Verify data integrity
5. Resume operations

### Accidental Deletion
1. Stop application writes immediately
2. Identify deleted data
3. Use PITR to restore to point before deletion
4. Verify restored data
5. Resume operations

---

## Support Contacts

- **Atlas Support**: Available 24/7 for paid tiers
- **Emergency**: Use Atlas UI → Support
- **Documentation**: https://docs.atlas.mongodb.com/

---

## Quick Reference

### Connection String Format
```
mongodb+srv://<username>:<password>@<cluster>.mongodb.net/<database>?retryWrites=true&w=majority
```

### Estimated Costs (Monthly)
- Production (M10): ~$74-92/month
- Staging (M2): ~$9/month
- Development (M0): Free

### Key Metrics to Monitor
- CPU usage: < 70%
- Memory usage: < 80%
- Connection count: < 70% of max
- Query latency (p99): < 100ms
- Replication lag: < 5 seconds

