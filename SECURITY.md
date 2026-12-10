# Security policy

## Data handling
- Never commit real patient, employee, billing, authentication, or clinic operational data.
- Keep SQLite databases, WAL/SHM journals, backups, exports, and local environment files out of Git.
- Demo data must be synthetic and must never be copied from a real clinic database.
- Treat demo usernames and passwords in source code as public and rotate/change them before any public deployment.

## Deployment
- Do not enable demo mode in production unless the deployment is intentionally a public demonstration with an isolated demo database.
- Keep production secrets in the hosting provider's secret/environment-variable store.
- Use a separate database and storage location for every clinic tenant before enabling multi-clinic SaaS usage.
- Restrict backup access and encrypt backups at rest and in transit.

## Before release
1. Run `npm ci`, `npm run lint`, `npm test`, and `npm run build`.
2. Verify that the production environment has demo mode disabled.
3. Verify that no real patient data, secrets, database files, or backup artifacts are tracked by Git.
4. Test role access with each supported role and verify financial actions are audited.

## Reporting
If you discover a security issue, do not publish patient data, credentials, or exploit details in a public issue. Contact the repository owner privately.
