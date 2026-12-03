# OurFuture

Shared personal finance workspace for managing accounts, transactions, home installments, and wedding goals.

## Stack
- HTML, CSS, JavaScript
- Supabase Auth + PostgreSQL + Row Level Security
- GitHub Pages

## Setup
1. Create a Supabase project.
2. Run the OurFuture database foundation SQL in Supabase SQL Editor.
3. Open `assets/js/config.js`.
4. Replace `YOUR_SUPABASE_PROJECT_URL` and `YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY` with your project's URL and publishable/anon key.
5. Enable GitHub Pages from repository Settings → Pages → Deploy from branch → `main` → `/ (root)`.

Never put a Supabase `service_role` or secret key in frontend code.

## Current scope
- Supabase email/password sign-in
- Accessible account overview
- Manual income and expense entries
- Initial pages for wedding goals and home installments

Transfers, account onboarding, and full security hardening are subsequent implementation steps.
