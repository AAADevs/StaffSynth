# SaaS Readiness Checklist

| Area | Status | Notes / Required Actions |
| --- | --- | --- |
| Repository structure (`client/`, `server/`, `shared/`) | ✅ | Frontend, backend, and shared schema separation already in place. |
| Environment configuration | ⚠️ | Added `config/env.example`. Need to document how to load these variables in deployment pipelines and ensure secrets are provided per environment. |
| Authentication & session handling | ⚠️ | Local Passport strategy works only for development. Replace with production-grade provider (e.g., Crossway Auth, Auth0, custom email/password with MFA) before going live. |
| Role-based access control | ⚠️ | Client and server both rely on simple role checks. Normalize roles server-side and enforce consistent casing to avoid bypasses. Consider storing permissions in DB. |
| Multi-tenancy / organization isolation | ❌ | All domain tables (`employees`, `departments`, etc.) are global. Introduce `organizations` (tenants) table and add `organizationId` FK to every tenant-bound entity. Guard every query by authenticated `organizationId`. |
| Subscription management | ⚠️ | `subscriptions` table exists but only enforces a 3-day trial. Define plans, billing cycle, quotas, and webhook handlers before enabling public signup. |
| Company onboarding & settings | ⚠️ | `companySettings` is single-row, implying one company per deployment. After adding multi-tenancy, convert to per-organization settings. |
| Data storage | ⚠️ | `storage.ts` still uses Mongo while `shared/schema.ts` targets PostgreSQL/Drizzle. Decide on one persistence layer, remove the other, and align migrations/backups accordingly. |
| Background processing / schedulers | ⚠️ | Sync jobs run inline via API routes. For SaaS scale, move long-running ZKTeco sync and notification dispatch to background workers or queues. |
| CI/CD & Testing | ⚠️ | No automated tests or pipelines were found. Add unit/integration tests plus deployment scripts before production release. |
| Documentation & onboarding | ⚠️ | README covers product vision but lacks deployment, tenant management, and ops runbooks. Expand docs once architecture decisions above are implemented. |

## Immediate Next Steps

1. **Finalize tenancy model**: Design `organizations` table, join tables, and request-scoped `organizationId`. Update auth to associate each user with exactly one (or many) organizations.
2. **Choose single datastore**: Either finish the PostgreSQL move (preferred for multi-tenant SaaS) or delete Drizzle artifacts and double down on Mongo. Mixed usage will block production readiness.
3. **Harden auth**: Introduce secure signup/signin, password policies, and MFA. Lock down all `/api` routes with consistent middleware that validates role + organization membership.
4. **Subscription engine**: Define plan metadata, usage enforcement, renewal/expiration jobs, and upgrade/downgrade flows before exposing to new companies.
5. **Operational readiness**: Add `.env` instructions, secrets management, observability, backup/restore procedures, health checks, and automated tests.

Treat this document as a living checklist and update statuses as each gap is closed.

