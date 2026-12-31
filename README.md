# Kudil app

Pages are in `public/`. Everything else runs through `lib/app.js`, and all data is in a Postgres database.

## Online (Vercel + Supabase)

Vercel reads `vercel.json`. It needs two settings (Project → Settings → Environment Variables):

- `POSTGRES_URL`: added by Vercel itself when you connect a Supabase database under **Storage**.
- `KUDIL_SETUP_CODE`: a long secret you make up, at least 16 characters. Mark it Sensitive.

The tables and starting teachings are made on the first visit. Then open `/#/setup` to make Ayya's account. The same page sets a new password if Ayya forgets it. Keep the code private: anyone who has it can take over Ayya's account.

## On this computer

Needs Node.js 24. First time: `npm install`. Then:

- `npm start`: http://localhost:4321. It prints a setup code for `/#/setup`. Data is in the `data` folder, separate from the online data.
- `npm run demo`: a practice copy at http://localhost:4322. The logins are in `test/demo.js`.
- `npm test`: every check, against both this version and a copy of how Vercel runs it.

To back up the local copy, stop it and copy `data`. That folder is private and never goes to Git.

## Still to do before followers join

- Forgotten passwords for followers (needs an email service). For now only Ayya's can be reset.
- A privacy notice. Followers' journals are not shown to Ayya in the app, but whoever manages the Supabase project can technically read the database.
- Backups: check what your Supabase plan includes.
