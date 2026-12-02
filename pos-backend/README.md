# pos-backend

The server ("backend") of the Restaurant POS. It will store restaurants, staff, menus and orders
in MongoDB and let many devices share them. **This is Step 1: the foundation only.** It starts,
connects to the database, proves the database supports transactions, and answers two health
checks. There is no login, menu or orders yet (those are Steps 2 to 8).

> The folder sits **next to** `pos-frontend`, inside the same Git repository:
> ```
> POS folder/
> ├── .git/
> ├── pos-frontend/
> └── pos-backend/     <- this folder
> ```

## What you need

- Node.js 22 or newer (you have v24, which is fine) and npm
- Your MongoDB Atlas cluster and its connection string (kept private, never shared or committed)

## First-time setup (Windows)

Open PowerShell (or Command Prompt) and run these **one at a time**.

**1. Go to this folder**
```
cd "C:\Users\HP\Desktop\POS folder\pos-backend"
```

**2. Install the libraries** (creates a `node_modules` folder; it is ignored by Git)
```
npm install
```

**3. Create your private settings file**
```
copy .env.example .env
```
`.env` holds your secrets. Git ignores it, so it is never uploaded. `.env.example` is only a template
and must never contain real passwords.

**4. Put your Atlas connection string in `.env`**

Open it with `code .env` (VS Code) or `notepad .env`. In Atlas go to
*Database > Connect > Drivers > Node.js* and copy the connection string. It looks like
`mongodb+srv://<username>:<db_password>@<cluster-host>/?...`. Paste it after `MONGODB_URI=` and
replace `<db_password>` with your real password (remove the `<` and `>` too).

If your password has special characters, they must be "URL-encoded" in the string:

| Character | Write it as | | Character | Write it as |
|---|---|---|---|---|
| `@` | `%40` | | `/` | `%2F` |
| `:` | `%3A` | | `?` | `%3F` |
| `#` | `%23` | | space | `%20` |
| `%` | `%25` | | `+` | `%2B` |

Do not add a database name to the string; the app selects `restaurant_pos` by itself
(the `MONGODB_DB_NAME` setting).

**5. Test your real Atlas database**
```
npm run check:db
```
This is the check that matters for Atlas. It connects, pings, and runs a test **transaction that is
rolled back, so nothing is saved**. It never prints your password. You want to see:
```
  PASS  Settings are valid
  PASS  Connected to the database "restaurant_pos"
  PASS  Database answers (ping)
  PASS  Transactions work (...)
Result: READY.
```
If it fails, it tells you what to check (most often: your current IP address is not
**Active** in Atlas > Network Access, or the password is wrong or not URL-encoded).
Your home IP address can change, so this is the first thing to check if it worked yesterday and fails today.

**6. Start the server**
```
npm run dev
```
Leave that window open and visit these in your browser:

- http://localhost:4000/api/v1/health -> `{"status":"ok"}` (the program is running)
- http://localhost:4000/api/v1/health/ready -> `{"status":"ready"}` (the database works too)

The server listens only on your own computer (`127.0.0.1`), so other devices on your Wi-Fi cannot reach it.

Stop it with **Ctrl + C** (it shuts down cleanly). `npm run dev` restarts itself when you edit a file.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the server while developing (auto-restarts on changes) |
| `npm run start:local` | Start once, reading `.env` |
| `npm run check:db` | Test your database settings (safe: saves nothing) |
| `npm run lint` | Check the code style and find mistakes |
| `npm test` | Run all automated tests |

## The automated tests

```
npm test
```
- The tests use a throw-away MongoDB that lives only on your computer (`127.0.0.1`) and is deleted
  afterwards. **They never touch Atlas.**
- **The first run downloads a MongoDB test program** (a few hundred MB), so it needs internet and can
  take several minutes. Later runs are much faster (usually under a minute). Windows may show a firewall question
  for `mongod`; it only listens on your own computer.
- **On Windows**, the MongoDB test program needs the *Microsoft Visual C++ Redistributable (x64)*. If `npm test` fails
  while starting MongoDB (for example a missing `.dll` or an exit code like `3221225781`), install that, restart the
  computer and run it again.
- The tests cover: settings validation, secrets never appearing in logs or errors, security headers,
  CORS, error format, request IDs, health and readiness (including a database that goes away),
  clean shutdown, the transaction check (replica set accepted, plain server refused) and `check:db`,
  the roles and permissions table, routes that must declare who may use them, the restaurant and staff
  records and their unique rules, and the "wall" that keeps one restaurant out of another's data
  (including many hostile attempts and simultaneous requests).

## What is in the folder

| Path | Purpose |
|---|---|
| `src/server.js` | The program you start; only wires things together |
| `src/app.js` | Builds the Express web app (separate so tests can use it) |
| `src/bootstrap.js` | Connect, check transactions, listen, and shut down cleanly |
| `src/config/env.js` | Checks your settings; refuses to start if they are wrong |
| `src/db/connection.js` | Database connection and the transaction check |
| `src/domain/access.js` | Roles and who may do what (the permission table) |
| `src/db/models/` | Restaurant and staff records, with their unique rules |
| `src/db/tenantRepository.js` | The wall: all restaurant data is read and written through it |
| `src/db/platformRepository.js` | The one lookup across restaurants (find a restaurant by its code) |
| `src/lib/` | Logger (hides secrets), error type, secret remover |
| `src/middleware/` | Request ID, security headers and CORS, 404, the one error format |
| `src/modules/auth/authorization.js` | Makes every route declare who may use it |
| `src/modules/health/` | The two health endpoints (later features each get their own module folder) |
| `scripts/check-db.js` | The `npm run check:db` command |
| `tests/` | Automated tests |
| `docs/ARCHITECTURE.md` | The decisions this system is built on |

## Settings (`.env`)

| Setting | Meaning | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test` or `production` | `development` |
| `HOST` | Address the server listens on: `127.0.0.1` = this computer only (safest), `0.0.0.0` = every network interface (only needed behind a proxy or in a container) | `127.0.0.1` |
| `PORT` | Port the server listens on | `4000` |
| `MONGODB_URI` | Atlas connection string (**secret**) | required |
| `MONGODB_DB_NAME` | Database to use | `restaurant_pos` |
| `CORS_ORIGINS` | Websites allowed to call the API (comma separated; https only in production) | `http://localhost:5173` in development, required in production |
| `LOG_LEVEL` | How much to log | `info` |
| `TRUST_PROXY` | How many proxy servers are in front (0 or 1 usually) | `0` |

## Rules for secrets

- Never put a real password or connection string in code, `.env.example`, README, an issue or a chat.
- Never commit `.env` (the `.gitignore` files already exclude it). Before each commit, check the list in
  `git status` shows no `.env`.
- The app uses only the restricted Atlas application user, never your Atlas administrator account.
- If a password is ever exposed, change it in Atlas > Database Access straight away.

## Troubleshooting

| You see | Likely cause and fix |
|---|---|
| `MONGODB_URI: is required` | `.env` is missing or the line is empty. Do step 3 and 4 again. |
| `still contains a placeholder` | You left `<db_password>` in the string. Put the real password there. |
| `The database could not be reached` | Atlas > Network Access: your current IP must be listed and Active. |
| `rejected the username or password` | Check the user in Atlas > Database Access; URL-encode special characters. |
| `needs a replica set` | You are pointing at a plain MongoDB. Atlas clusters are fine. |
| `Port 4000 is already in use` | Another program (often an old copy of this server in another window) uses it. To find it in PowerShell: `netstat -ano \| findstr :4000` (the last number is the process ID), then `tasklist /FI "PID eq 1234"` shows its name. Close it, or change `PORT` in `.env`. |
| `listen EADDRNOTAVAIL` | `HOST` is an address this computer does not have. Use `127.0.0.1`. |
| `npm run dev` says `.env` not found | Run the commands in the `pos-backend` folder and create `.env` (step 3). |
