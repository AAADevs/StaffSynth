# QA Smoke Testing

This guide adds a minimal, repeatable smoke test for core auth + attendance flows and the SSE connection.

## Prerequisites

- App server running locally (default `npm run dev`)
- A database configured for the environment

## Run the smoke test

```bash
npm run qa:smoke
```

### Environment variables

The script uses these optional environment variables:

- `QA_BASE_URL` (default: `http://localhost:3000`)
- `QA_EMAIL` (use an existing account instead of sign-up)
- `QA_PASSWORD` (default: `TestPass123!`)

If no `QA_EMAIL` is provided, the script creates a random account.

## What it checks

- Sign-up or sign-in (session cookie set)
- `GET /api/auth/user` returns session data
- SSE connect to `GET /api/attendance/events` (expects `type: "connected"`)
- `GET /api/attendance` returns JSON

## Exit codes

- `0`: all checks passed
- `1`: at least one check failed
