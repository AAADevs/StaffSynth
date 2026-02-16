# Environment Variables (Canonical)

This document defines the supported environment variable surface after config cleanup.

## Core Runtime

- `NODE_ENV` (`development` | `production`)
- `PORT`
- `SESSION_SECRET`
- `BASE_URL` (server/public base URL for invitation links)
- `FRONTEND_URL` (client app origin; CORS + link fallback)
- `API_BASE_URL` (optional additional allowed CORS origin)

## Database (MongoDB)

- `MONGODB_URI` (primary)
- `DATABASE_URL` (accepted alternate)
- `MONGODB_URI_ALT`
- `MONGODB_URI_LEGACY`
- `MONGODB_URI_NOSRV`
- `MONGODB_DB_NAME`
- `MONGODB_MAX_RETRIES`
- `MONGODB_INITIAL_DELAY_MS`
- `MONGODB_MAX_DELAY_MS`
- `MONGODB_ENCRYPTION_KEY`

## Authentication / OAuth

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_CALLBACK_URL`

## Email / Invitations

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USER`
- `SMTP_PASSWORD`
- `SMTP_FROM`

## Biometric Device Defaults

- `BIOMETRIC_DEVICE_IP`
- `BIOMETRIC_DEVICE_PORT`
- `BIOMETRIC_DEVICE_TYPE`
- `BIOMETRIC_COLLECTION_NAME`
- `BIOMETRIC_LOGS_RETENTION_DAYS`

## WhatsApp / Meta

- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
- `WHATSAPP_META_IP_ALLOWLIST`
- `META_APP_ID`
- `META_APP_SECRET`

## Storage / Objects

- `STORAGE_PROFILE`
- `PRIVATE_OBJECT_DIR`
- `PUBLIC_OBJECT_SEARCH_PATHS`

## Deployment/Platform Detection

- `VERCEL`
- `VERCEL_URL`
- `RAILWAY_ENVIRONMENT`
- `REDIS_URL`

## Script/Maintenance Variables

These are used by maintenance/indexing/cleanup scripts and are not required for normal API runtime.

- `ARCHIVE_ROOT`
- `ARCHIVE_BATCH_SIZE`
- `ATLAS_FREE_MAX_BYTES`
- `CLEANUP_DAYS`
- `CLEANUP_BATCH_SIZE`
- `CLEANUP_PAUSE_MS`
- `CONFIRM_DELETE`
- `DRY_RUN`
- `HEROKU_APP_NAME`
- `RAW_PUNCH_MIGRATION_BATCH_SIZE`
- `SLACK_WEBHOOK_URL`
- `TEST_MONGODB_URI`

## Removed Obsolete Variables

The following env variables were removed from runtime behavior and should no longer be used:

- `DEBUG_VERBOSE`
- `ATTENDANCE_PARAM_DEBUG`
- `DEV_DB_TOLERANT`
- `DEV_FORCE_ROLE`
- `DEV_DISABLE_STATIC_IP`
- `APP_URL` (use `BASE_URL` and/or `FRONTEND_URL`)
- `ZKTECO_DEVICE_IP` (use `BIOMETRIC_DEVICE_IP`)
- `ZKTECO_DEVICE_PORT` (use `BIOMETRIC_DEVICE_PORT`)
- `ZKTECO_DEVICE_TYPE` (use `BIOMETRIC_DEVICE_TYPE`)
- `ENABLE_BIOMETRIC_SYNC`
- `ENABLE_AUTO_REPAIR`
- `ENABLE_CHANGE_STREAMS`
- `ENABLE_DEVICE_STATUS_LISTENER`
