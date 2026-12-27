# Remote Import (Desktop)

Remote Import downloads a direct HTTPS file URL on the Kadam Cloud server and stores the result in the user's private `kadam-cloud-files` bucket. The desktop app does not download the source URL directly to the PC.

## Requirements

- Configure `SUPABASE_URL` and `SUPABASE_ANON_KEY` for the app.
- Configure a valid server-side `SUPABASE_SERVICE_ROLE_KEY`. Never expose this key in renderer code or commit it to the repository.
- Apply `supabase/migrations/20261220_05_remote_import_jobs.sql` to the same Supabase project before using Remote Import.
- Keep the `kadam-cloud-files` Storage bucket private.

## Security and controls

The server validates HTTPS URLs, resolves and pins public DNS addresses, blocks private/reserved destinations and unsafe file types, and revalidates redirects. Requests require a verified Supabase session and are rate limited. Jobs are scoped to the authenticated user and support pause, resume, cancel, retry, and dismissal from the Transfers panel.

The migration is additive and is included here for deployment parity; it is not applied automatically by the desktop build.
