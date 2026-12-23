# VietSage VPS deployment

This repo ships a production Docker Compose stack with Nginx as the only public ingress:

- `vietsage.com/` -> temporary launch-hold page served by Nginx, so the public landing page is hidden without rebuilding the frontend
- `vietsage.com/preview` -> current landing page proxied to `frontend:3000`
- `www.vietsage.com/` -> temporary launch-hold page served by Nginx
- `www.vietsage.com/preview` -> current landing page proxied to `frontend:3000`
- `stay.vietsage.com` -> dashboard/frontend on `frontend:3000`
- `booking.vietsage.com` -> public storefront served by `frontend:3000` via host-based rewrite in `src/proxy.ts` (`/booking-site`), with `/api/v1/public/booking/*` proxied directly to `auth-service:8080` and non-public `/api/*` blocked at Nginx
- `vietsage.com/api/*` -> frontend BFF on `frontend:3000` (which reaches `auth-service:8080`); `/socket.io/` -> `auth-service:8080`

The current codebase contains one Next.js frontend app with dashboard routes inside it, so `stay.vietsage.com` points to the same local frontend port. If the dashboard becomes a separate process later, change the `stay.vietsage.com` `proxy_pass` in `deploy/nginx/vietsage.conf` to that dashboard port.

## 1. Pull code on the VPS

```bash
cd /path/to/vietsageWeb
git pull
```

## 2. Create production secret files

Docker is the production deployment path. Runtime secrets live under `secrets/**` and are ignored by git.

```bash
bash scripts/init-secrets.sh
```

Then edit these files directly on the VPS and fill real values:

- `secrets/production/postgres.env` — `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `secrets/production/auth-service.env` — `DATABASE_URL`, JWT secrets/TTLs, CORS, auth admin, rate limits, optional Google/Telegram values
- `secrets/production/frontend.env` — `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `AUTH_SECRET`, `AUTH_TRUST_HOST`, public frontend URLs/options
- `secrets/production/n8n.env` — a fresh production-only `N8N_ENCRYPTION_KEY` plus hardened n8n runtime settings

See `docs/SECRETS.md` for the full key inventory. Do not commit `secrets/**/*.env` or `secrets/**/*.json`.

For local Docker, use the same shape under `secrets/docker/*.env`:

```bash
bash scripts/init-secrets.sh
docker compose -f docker-compose.yml config
docker compose -f docker-compose.yml up -d --build
```

## 3. Build, migrate, and start Docker services

```bash
docker compose -f docker-compose.prod.yml config
python scripts/verify-production-migration.py
bash scripts/build-production-images.sh auth-service open-mrz frontend
docker compose -f docker-compose.prod.yml run --rm migrate
docker compose -f docker-compose.prod.yml run --rm seed
docker compose -f docker-compose.prod.yml up -d postgres auth-service open-mrz n8n
```

`scripts/build-production-images.sh` checks live host resources before building so production containers are not starved or OOM-killed:

- **Pre-flight safety gates**: aborts if free disk `< 5 GiB` (`MIN_FREE_DISK_GB`) or `MemAvailable + SwapFree < 2048 MiB` (`MIN_BUILD_TOTAL_MB`).
- **Adaptive concurrency (`BUILD_MODE=auto`, default)**: enables parallel Docker builds (`COMPOSE_PARALLEL_LIMIT=2`) only when `vCPU >= 4` (`MIN_PARALLEL_CPUS`), `MemAvailable >= 5500 MiB` (`MIN_PARALLEL_AVAIL_MB`), and 1-minute load `<= 75%` of CPU capacity (`MAX_PARALLEL_LOAD_PCT`). Otherwise it falls back to sequential builds with `nice -n 10 ionice -c2 -n7` and an adaptive `NODE_MAX_OLD_SPACE_SIZE` heap cap.
- **Manual override / dry run**: use `BUILD_MODE=parallel|sequential` or `--dry-run` (e.g. `bash scripts/build-production-images.sh --dry-run auth-service frontend`). `FRONTEND_BUILD_AUTH_SECRET` is generated ephemerally when building `frontend` and unset automatically on exit.

On the first n8n start, create the owner immediately through an SSH tunnel; the editor is not public:

```bash
ssh -L 5678:127.0.0.1:5678 user@vps
# Open http://127.0.0.1:5678 locally, create the owner, then enable 2FA.
```

Create these three credentials in the production n8n UI before publishing the workflow:

- `VietSage Chat Webhook Key` (`httpHeaderAuth`) — same value as `LOCALMATE_N8N_WEBHOOK_SECRET` in `secrets/production/frontend.env`;
- `VietSage Knowledge Key` (`httpHeaderAuth`) — same value as `LOCALMATE_KNOWLEDGE_API_KEY` in `secrets/production/auth-service.env`;
- `VietSage LocalMate Model V2` (`openAiApi`) — production model-router base URL and API key.

The values stay in the n8n encrypted credential store; do not put model credentials into Compose or env files. Import the tracked workflow first:

```bash
docker compose -f docker-compose.prod.yml cp \
  deploy/n8n/workflows/vietsage-localmate-concierge.json \
  n8n:/tmp/vietsage-localmate-concierge.json
docker compose -f docker-compose.prod.yml exec n8n \
  n8n import:workflow --input=/tmp/vietsage-localmate-concierge.json
```

Open the imported inactive workflow through the SSH tunnel, reselect all three production credentials, and run one grounded manual test. Only then publish and start the public application services:

```bash
docker compose -f docker-compose.prod.yml exec n8n \
  n8n publish:workflow --id=aeDgPC3ojuxfWbrY
docker compose -f docker-compose.prod.yml up -d frontend nginx
```

Do not enable the production frontend until `POST /webhook/vietsage-localmate-knowledge` passes the authenticated smoke test; otherwise the BFF starts healthy but guest chat returns upstream errors.

`seed` runs after migrations and before application startup. It is idempotent; it upserts the default roles, permissions, super admin, and all `DEFAULT_CODES`, including `FOLIO`, `INVOICE`, `PAYMENT`, `MARKETPLACE_CATEGORY`, `MARKETPLACE_SERVICE`, and `SERVICE_TENANT`. It does not reset or recreate the database.

`FRONTEND_BUILD_AUTH_SECRET` is an ephemeral BuildKit secret used only while Next.js collects route data. It is not persisted in the image or production secret files.

The one-shot `migrate` service runs `prisma migrate deploy` from the production auth-service image after PostgreSQL becomes healthy. `auth-service` uses `condition: service_completed_successfully` for both `migrate` and `seed`, so a failed migration or seed prevents backend rollout. Never replace these steps with `prisma db push`, `prisma migrate reset`, or database recreation. Review failures and stop the release instead.

`docker compose up -d --build` also respects the migration gate, but the explicit build → migrate → start sequence above keeps release logs and failure boundaries easier to inspect.

Production Compose builds stable local image tags (`vietsage-frontend:prod`, `vietsage-auth-service:prod`) instead of deploy-only `latest` tags. The frontend, auth-service, and pinned n8n containers run as non-root users with `read_only`, `tmpfs`, `no-new-privileges`, `cap_drop: [ALL]`, and health checks. The frontend image uses Next.js standalone output and the existing `pnpm-lock.yaml`; no `package-lock.json` is required for the frontend Docker build.

The application services use explicit production networks. PostgreSQL is reachable only on the internal `backend` network. Frontend, n8n, and auth-service share the internal `automation` network; Nginx is deliberately excluded from it. A dedicated `n8n-egress` network gives only n8n outbound access to the model provider. n8n exposes its editor only on VPS loopback for SSH tunneling and is never routed by public Nginx. Frontend, backend, and PostgreSQL do not publish host ports; Nginx is the only public ingress.

Check container readiness without publishing application ports. `/health` is process liveness;
`/health/ready` additionally queries PostgreSQL and is the container dependency gate:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml exec auth-service node -e "fetch('http://127.0.0.1:8080/health/ready',{signal:AbortSignal.timeout(3000)}).then(async r=>{console.log(r.status, await r.text());process.exit(r.ok?0:1)}).catch(()=>process.exit(1))"
docker compose -f docker-compose.prod.yml exec frontend node -e "fetch('http://127.0.0.1:3000/icon.png').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
docker compose -f docker-compose.prod.yml exec n8n wget -qO- http://127.0.0.1:5678/healthz/readiness
bash scripts/check-n8n-health.sh
docker compose -f docker-compose.prod.yml ps --format 'table {{.Name}}\t{{.Status}}\t{{.Ports}}'
```

Run the static production-topology regression check before deployment:

```bash
python scripts/verify-production-topology.py
```

## 4. Docker-managed Nginx (current production path)

Production Compose includes `nginxinc/nginx-unprivileged:1.28-alpine` as the only published HTTP/HTTPS service. Host ports `80/443` map to unprivileged container ports `8080/8443`. It mounts the selected Docker Nginx config, waits for healthy frontend/backend containers, and routes by Docker service DNS:

- `frontend:3000` for the frontend, `/api/*` BFF, Auth.js, and the `booking.vietsage.com` public storefront (host-rewritten to `/booking-site` before Auth.js);
- `auth-service:8080` for Socket.IO, `/api/v1/public/booking/*`, and direct backend services;
- `postgres` remains available only to the backend network.

### Direct Booking (`booking.vietsage.com`) VPS Cutover Checklist

1. **TLS Certificate SAN (`docker-vietsage-tls.conf`):** `booking.vietsage.com` shares `/etc/letsencrypt/live/vietsage.com/fullchain.pem`. Before switching VPS Nginx to `docker-vietsage-tls.conf`, ensure `booking.vietsage.com` is included in that certificate's SAN list (or keep Cloudflare SSL terminating in front of host Nginx).
2. **Default Payment Mode:** `DIRECT_BOOKING_STRIPE_ENABLED` defaults to `false` in `auth-service` (pay-at-hotel confirmation without pre-payment/deposit).
3. **Retire Legacy `VietSage-Booking` Stack:** Stop and remove the legacy `booking-backend`, `booking-frontend`, and `booking-postgres` containers and remove `/etc/nginx/sites-enabled/booking.vietsage.com` once `booking.vietsage.com` is served by `fullstack-vietSage` Nginx (`docker-vietsage.conf` / `docker-vietsage-tls.conf`).

Development uses slashless `/socket.io` only through the same-origin Next proxy to avoid its trailing-slash redirect. Production keeps `/socket.io/` routed directly to Nest by Nginx. Next-only production Socket.IO proxying is unsupported; configure `NEXT_PUBLIC_REALTIME_URL` with a browser-reachable backend origin or provide direct upstream Socket.IO routing.

Run the static checks before building:

```bash
python scripts/verify-production-topology.py
python scripts/verify-production-nginx.py
```

For local HTTP smoke testing without occupying port 80:

```bash
NGINX_HTTP_PORT=18080 docker compose -f docker-compose.prod.yml up -d --build
curl -fsS -H 'Host: vietsage.com' http://127.0.0.1:18080/nginx-health
curl -fsS -H 'Host: vietsage.com' http://127.0.0.1:18080/api/health
curl -fsS -H 'Host: vietsage.com' http://127.0.0.1:18080/api/auth/session
curl -fsS -H 'Host: stay.vietsage.com' http://127.0.0.1:18080/ >/dev/null
```

The Docker Nginx edge applies per-client-IP admission limits and returns `429` immediately when a bucket is exhausted:

| Route class | Sustained rate | Immediate burst | Concurrent connections |
| --- | ---: | ---: | ---: |
| `/api/auth/*` | 10 requests/second | 20 | 80 |
| `/api/*` and `/api/health` | 60 requests/second | 120 | 80 |
| `/api/cccd-mobile/*` | 4 requests/second | 8 | 80 |

Bursts use `nodelay`, so Nginx sheds excess traffic instead of building a latency queue. When host Nginx forwards to Docker Nginx, the inner edge accepts `X-Forwarded-For` only from the private Docker proxy range (`172.16.0.0/12`) before applying the per-IP key.

Each public application host also caps total proxied connections at `400`, fails upstream connection
attempts after `2s`, and bounds upstream send/read time at `125s` so approved long KBTT/OCR calls fit
without leaving unbounded requests. The backend uses a 10-connection PostgreSQL pool with bounded
acquisition, lock, statement, query, transaction, header, and request deadlines. Keep the global pool
budget below PostgreSQL `max_connections` when adding application replicas.

Run the dependency-free local harness only against localhost by default:

```bash
node scripts/load-test.mjs http://127.0.0.1:8080/health/ready 1000 50
```

Remote targets are refused unless `LOAD_TEST_ALLOW_REMOTE=1`; production load generation still
requires explicit target, rate/concurrency, duration, and stop-threshold approval.

All Docker Nginx published ports bind to `127.0.0.1`; untrusted clients cannot call the inner edge directly or spoof `X-Forwarded-For`. In the current host-Nginx topology, set `NGINX_HTTP_PORT=18080` and `NGINX_HTTPS_PORT=18443`, then proxy public `80/443` from host Nginx to those loopback ports. Only leave the variables unset when Docker Nginx itself owns loopback `80/443` and no host listener occupies them. Frontend, backend, and PostgreSQL do not publish host ports.

Production auth-service logging defaults to `WARN`: successful HTTP and routine `INFO` events are suppressed, while `4xx`, `5xx`, warnings, errors, and security events remain available. For a bounded debug window, recreate only auth-service with `AUTH_LOG_LEVEL=DEBUG`, inspect with `docker logs --since 10m -f vietsage-auth-service`, then unset the override and recreate auth-service again. Do not truncate Docker log files manually; `json-file` rotation already caps each production container at five 10 MB files.

## 5. Legacy host-Nginx cutover reference

Do not run host Nginx and Docker Nginx on the same `80/443` ports. The commands below are retained only as a cutover/fallback reference for installations that deliberately keep Nginx on the host instead of using the Compose service.

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
sudo cp deploy/nginx/vietsage.conf /etc/nginx/sites-available/vietsage.com
sudo ln -sf /etc/nginx/sites-available/vietsage.com /etc/nginx/sites-enabled/vietsage.com
sudo nginx -t
sudo systemctl restart nginx
```

## 6. Open firewall ports

On the VPS:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw status
```

If your provider has an external firewall/security group, also allow inbound TCP `80` and `443` there.

## 7. Issue HTTPS certificates with Docker Certbot

The Compose TLS lifecycle uses:

- `certbot_webroot` for `/.well-known/acme-challenge/`;
- `letsencrypt` for certificate/account state;
- `deploy/nginx/docker-vietsage.conf` for HTTP bootstrap;
- `deploy/nginx/docker-vietsage-tls.conf` for HTTPS runtime.

Make sure DNS points to the VPS before running Certbot:

- `vietsage.com` A -> `72.62.69.172`
- `www.vietsage.com` CNAME -> `vietsage.com`
- `stay.vietsage.com` A -> `72.62.69.172`

Also ensure no host Nginx process is occupying ports `80/443` when cutting over to Docker Nginx. The current VPS may already have host Nginx and valid certificates; stop or migrate it only in an approved maintenance window.

Validate the repository configuration:

```bash
python scripts/verify-production-tls.py
bash -n scripts/bootstrap-production-certificates.sh scripts/renew-production-certificates.sh
```

Bootstrap against Let's Encrypt staging first:

```bash
CERTBOT_EMAIL=ops@example.com \
CERTBOT_ENVIRONMENT=staging \
bash scripts/bootstrap-production-certificates.sh
```

Verify the staging certificate and all routes. Then replace it with a production certificate; production mode intentionally uses `--force-renewal` so the still-valid staging certificate cannot be retained:

```bash
CERTBOT_EMAIL=ops@example.com \
CERTBOT_ENVIRONMENT=production \
bash scripts/bootstrap-production-certificates.sh
```

Run the real renewal rehearsal after the production certificate exists:

```bash
bash scripts/renew-production-certificates.sh dry-run
```

Schedule `bash scripts/renew-production-certificates.sh renew` through the VPS scheduler only after the dry run succeeds. The renewal script validates and reloads Nginx after Certbot succeeds. HSTS is emitted only by the TLS virtual hosts; the HTTP bootstrap virtual hosts do not emit it.

## 8. Verify externally

```bash
curl -I http://vietsage.com
curl -fsSI https://vietsage.com
curl -fsSI https://www.vietsage.com
curl -fsSI https://stay.vietsage.com
curl -fsS https://vietsage.com/api/health
openssl s_client -connect vietsage.com:443 -servername vietsage.com </dev/null
```

Expected result:

- HTTP returns a redirect to HTTPS after Certbot redirect mode is enabled.
- HTTPS returns a valid certificate.
- `vietsage.com/` and `www.vietsage.com/` show the temporary launch-hold page.
- `vietsage.com/preview` and `www.vietsage.com/preview` show the current marketing landing page through the frontend app.
- `stay.vietsage.com` reaches the dashboard routes in the frontend app.

## 9. Operations, backup, and release rehearsal

Production services have explicit CPU, memory, and PID limits based on measured idle usage with safety headroom. Every service uses the Docker `json-file` driver with `10m` files and five-file retention. Verify the rendered/runtime constraints before cutover:

```bash
python scripts/verify-production-hardening.py
docker compose -f docker-compose.prod.yml config --quiet
docker inspect vietsage-auth-service vietsage-open-mrz vietsage-frontend vietsage-nginx
```

The application, n8n, OpenMRZ, and ingress containers use read-only root filesystems, `no-new-privileges`, dropped capabilities, and non-root image users. OpenMRZ is reachable only by the frontend on the dedicated internal `ocr` network; port `8787` is never published. Browser uploads use the authenticated hotel-scoped BFF, so reception computers need no local OCR installation. PostgreSQL needs a writable data volume and therefore does not use a read-only root filesystem.

Back up n8n as one recovery unit: the `n8n_vietsage_data` volume plus the matching production `N8N_ENCRYPTION_KEY`. Use `BACKUP_DIR=/secure/off-host/n8n bash scripts/backup-n8n-volume.sh`; it stops n8n briefly for a consistent SQLite archive, restarts it, and writes a SHA-256 checksum. Rehearse restoration into a new temporary volume; never overwrite the live volume during a drill. Schedule `bash scripts/check-n8n-health.sh` from the VPS monitor and alert on non-zero exit. Provider latency still requires separate application telemetry because readiness only proves the n8n process and SQLite are available.

Create an encrypted/off-host production backup according to the VPS storage policy. The repository helper creates a PostgreSQL custom-format dump, a SHA-256 checksum, and permissions restricted by `umask 077`:

```bash
BACKUP_DIR=/secure/off-host/staging bash scripts/backup-production-postgres.sh
sha256sum -c /secure/off-host/staging/<backup>.dump.sha256
```

Rehearse restore only into a new database name:

```bash
bash scripts/restore-production-postgres.sh /secure/off-host/staging/<backup>.dump vietsage_restore_rehearsal
```

The restore helper refuses the live source database and any target database that already exists. It never drops a database. Image rollback does not roll back schema migrations; restore production data only through a separately approved incident procedure.

Use immutable application image references for a release:

```bash
export AUTH_SERVICE_IMAGE=registry.example/vietsage-auth-service:<release-id>
export OPEN_MRZ_IMAGE=registry.example/vietsage-open-mrz:<release-id>
export FRONTEND_IMAGE=registry.example/vietsage-frontend:<release-id>
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml run --rm migrate
docker compose -f docker-compose.prod.yml up -d --no-build auth-service open-mrz frontend nginx
```

For application rollback, set all three image variables to the previously verified tags and recreate `migrate`, `auth-service`, `open-mrz`, `frontend`, and `nginx`. The migration gate still runs; do not assume an older application image can reverse a newer database schema.

## 10. Stripe payment gateway deployment and testing (Localhost vs VPS)

The LocalMate marketplace module uses Stripe Checkout Sessions and Webhooks to collect platform confirmation fees.

### Local development testing (Localhost)

Because local machines lack a public HTTPS origin, Stripe cannot reach `http://localhost:8080/webhooks/stripe` directly. Use the Stripe CLI to tunnel webhook events:

```bash
# Forward events to local auth-service
stripe listen --forward-to localhost:8080/webhooks/stripe
```

On launch, Stripe CLI outputs a session signing secret:
```text
> Ready! Your webhook signing secret is whsec_xxx
```
Configure this secret in `services/auth-service/.env` under `STRIPE_WEBHOOK_SECRET`.

### VPS production / staging deployment

**Do NOT run Stripe CLI on the VPS.** Because the VPS possesses a public domain with HTTPS certificates issued by Certbot/Nginx, Stripe sends webhooks directly over HTTPS.

1. Navigate to Stripe Dashboard -> **Developers** -> **Webhooks** -> click **Add an endpoint**.
2. **Endpoint URL**: `https://vietsage.com/webhooks/stripe`
3. **Select events to listen for**:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.refunded`
   - `charge.dispute.created`
4. Click **Add endpoint**, then click **Reveal** under *Signing secret* to retrieve the permanent secret string (`whsec_...`).
5. Configure `secrets/production/auth-service.env`:
   ```env
   STRIPE_CHECKOUT_ENABLED=true
   STRIPE_SECRET_KEY=sk_live_... (or restricted rk_live_...)
   STRIPE_WEBHOOK_SECRET=whsec_...
   STRIPE_CHECKOUT_RETURN_BASE_URL=https://vietsage.com
   ```

## 11. Automated GitHub Actions CD, Rollback, and Telegram Alerts

Production deployments run automatically via `.github/workflows/deploy-prod.yml` and `scripts/deploy-production.sh` using a **build-once on GitHub Actions → GHCR → pull on VPS** pipeline:

- **Triggers**:
  - Automatic: after `CI Gate` succeeds on a push to `master` (or `main`). `CI Gate` uses per-job path filtering so unrelated jobs (such as Windows `qa-capture` or untouched services) are skipped while `CI Required` enforces that every applicable job succeeds.
  - Manual: via GitHub Actions -> **Deploy Production** -> **Run workflow** (supports custom `ref`, `services`, `build_mode` defaulting to `ghcr` with emergency `vps-auto`/`vps-sequential`/`vps-parallel` fallbacks, and `skip_rollback`).
- **Build-Once & Zero VPS Build Load**:
  - The workflow first inspects the VPS checkout (`git-clean-check`, `PREV_COMMIT`, and a single `git fetch`) and resolves only the runtime-affected services (`docs/`, `*.md`, and `*.test.*`/`*.spec.*` edits do not trigger image rebuilds).
  - Changed services are built on GitHub Actions with Docker Buildx (`type=gha,mode=max` layer cache) and pushed as immutable commit-SHA tags (`ghcr.io/<owner>/vietsage-<service>:<sha>` plus `:prod`).
  - On the VPS, the workflow authenticates an ephemeral, auto-deleted `DOCKER_CONFIG` directory against `ghcr.io` (using `github.token` by default or optional `GHCR_PULL_TOKEN`/`GHCR_PULL_USER`), then `scripts/deploy-production.sh` pulls only the changed images (`docker compose pull`), runs `migrate` and `seed` **once** (`--no-deps`) only when `auth-service` changed, and rolls out only the affected containers (`--no-build --no-deps`) plus Nginx refresh when needed.
- **Concurrency & Host Locking**: GitHub Actions uses `concurrency: deploy-production` (`cancel-in-progress: false`), and the VPS script holds `/tmp/vietsage-deploy.lock` via `flock` so overlapping deploys cannot corrupt state.
- **Automatic Rollback**: Before checking out the new commit or updating `.env` / `.release-images.env`, `scripts/deploy-production.sh` backs up those env files referencing the previous commit's images (still cached locally in the VPS Docker daemon). If preflight checks, image pull/build, migration, container startup, or post-deploy readiness checks fail, the script restores the previous Git commit and env files, recreates the touched containers (`--no-build --no-deps --force-recreate`), and re-verifies health. Note that Prisma migrations are forward-only; if a failure happens after `migrate`, the Telegram alert explicitly reports `MIGRATIONS_APPLIED=true`.

### Required GitHub Secrets (`Settings -> Secrets and variables -> Actions` or Environment `production`)

| Secret | Required | Description |
| --- | --- | --- |
| `VPS_HOST` | Yes | VPS IP or hostname (e.g. `72.62.69.172`) |
| `VPS_PORT` | No | SSH port (defaults to `22`) |
| `VPS_USER` | Yes | SSH user on VPS with Docker access |
| `VPS_SSH_KEY` | Yes | Dedicated Ed25519 private key for GitHub Actions (add matching `.pub` to `~/.ssh/authorized_keys` on VPS) |
| `VPS_SSH_KNOWN_HOSTS` | No | Optional pinned output of `ssh-keyscan -p <port> -H <VPS_HOST>` |
| `VPS_APP_DIR` | Yes | Absolute repo path on VPS (e.g. `/opt/vietsageWeb`) |
| `GHCR_PULL_TOKEN` | No | Optional PAT (`read:packages`) for VPS GHCR pull; defaults to ephemeral workflow `GITHUB_TOKEN` |
| `GHCR_PULL_USER` | No | Optional username paired with `GHCR_PULL_TOKEN`; defaults to `github.actor` |
| `TELEGRAM_BOT_TOKEN` | No | Bot token from `@BotFather` for start/success/rollback alerts |
| `TELEGRAM_CHAT_ID` | No | Target Telegram user/group chat ID |
| `TELEGRAM_THREAD_ID` | No | Optional topic ID when posting to a Telegram forum group |

Optional safety gate: configure a **Required reviewer** on the `production` GitHub Environment if you want a manual approval click before each rollout.

### Repair a failed run from Telegram

Use **Fix bằng Antigravity** or **Fix bằng Codex** on a failure alert. The same actions are available as `/fix [run_id]` and `/fixcodex [run_id]`. In a group, the operator's Telegram ID must be listed in `TELEGRAM_ALLOWED_USER_IDS` in the local bridge environment. The bridge verifies the failed run and attempt through GitHub and creates a separate local branch and worktree from the current upstream branch.

New requests run a bounded **CODE MODE** repair in that worktree: diagnose, fix, commit locally and run scoped Local CI on the exact commit. The bridge selects Linux jobs using the selectors in the candidate's `ci-gate.yml`, instead of always running backend and frontend. All required GitHub jobs (including Windows checks) still apply. `/fix` and `/fixcodex` do not authorize publication or deployment. The ordinary `/audit` command stays read-only.

Use `/fixdeploy [run_id]` (Antigravity) or `/fixdeploycodex [run_id]` (Codex) to authorize the whole flow for the verified repository, target branch and production environment: local fix/check → push repair branch → PR → required GitHub CI/reviews → protected merge → observe the merged commit's production deploy and readiness checks. A ready local repair also offers **Sửa đến deploy** as a single authorization. This does not permit direct pushes to `master`, protection bypasses, credential changes, manual VPS modifications or unapproved data operations.

Repair/deploy incidents use a **persisted loop with one initial cycle plus three retries**. The agent reserves each cycle through `--repair-round`, and `--repair-check` commits and checks its candidate. A new commit, failed local CI, GitHub failure, deploy failure or continuation never ends the loop before the retry budget is consumed: inspect the first failing step, fix the root cause, rerun the affected checks, and continue watching CI/CD until the exact merged SHA's production deploy and readiness checks pass. Stop earlier only for a real external blocker (lost connection, GitHub CLI authentication failure such as HTTP 401, missing permission/credentials, unreachable VPS/runner, required manual approval, or unresolved publication with unknown remote state). After three retries, report exhausted with the evidence; do not ask for an intermediate click. **Dừng sau bước hiện tại** remains the explicit operator stop; already-issued GitHub operations and the current command may finish. Deployment success is checked against the merged PR and the actual successful deploy target in the logs, not just the workflow run's SHA.

Codex runs through the signed-in local CLI (`codex` on PATH or `CODEX_EXE` in the bridge environment). Antigravity uses the existing local IDE session and queue. The Windows bridge needs to reload the local scripts when this flow is updated. GitHub sends the updated buttons on new alerts after the workflows are published.

Existing repair sessions retain their previous manual actions and authorization boundaries. Their **Commit cục bộ & kiểm tra**, **Chạy CI local**, and push approval remain available, but every publication now follows the protected-master workflow: exact local preflight → task branch push → PR → `CI Required`/reviews → squash merge → merged-commit deploy/readiness observation. Direct pushes to `master`/`main` are never an allowed shortcut. A code update does not silently grant those sessions production access. New sessions show only the actions relevant to the continuous flow, plus diff/run links.
