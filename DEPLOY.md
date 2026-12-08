# Deploying the API to a server over SSH

This puts the API and its PostgreSQL database on one Linux server (Ubuntu 22.04 or 24.04), running
in Docker, with Nginx in front serving HTTPS. It takes about 30 minutes the first time.

```
Internet ──HTTPS──> Nginx (:443) ──> API container (127.0.0.1:3000) ──> Postgres container (no public port)
```

Replace these placeholders throughout:

| Placeholder | Meaning |
| --- | --- |
| `SERVER_IP` | The server's public IP address |
| `api.example.org` | The domain for the API |
| `app.example.org` | The domain of the website (frontend) |

**Server size:** 2 GB RAM and 2 vCPUs is comfortable. With 1 GB, add swap (step 1) or the
image build can run out of memory.

---

## 1. Prepare the server (once)

Point a DNS **A record** for `api.example.org` to `SERVER_IP` first, so it has time to spread.

SSH in as root (or the user your provider gave you):

```bash
ssh root@SERVER_IP
```

Create a non-root user to deploy with, and let it use your SSH key:

```bash
adduser deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy
```

Firewall: allow only SSH and web traffic.

```bash
ufw allow OpenSSH
ufw allow 'Nginx Full' 2>/dev/null || { ufw allow 80/tcp; ufw allow 443/tcp; }
ufw enable
```

Optional, on a 1 GB server, add 2 GB of swap:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

From now on log in as `deploy`:

```bash
ssh deploy@SERVER_IP
```

Install Docker, Nginx and Certbot:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker deploy
sudo apt-get install -y nginx certbot python3-certbot-nginx git
exit   # log out and back in so the docker group takes effect
```

Check: `docker compose version` prints a version.

> Docker publishes container ports past `ufw`. That is why `docker-compose.prod.yml` binds the API
> to `127.0.0.1` only and does not publish Postgres at all. Keep it that way.

---

## 2. Put the code on the server

**Option A: Git (recommended).** Push this folder to a **private** repository (GitHub, GitLab), then
on the server:

```bash
cd ~
git clone git@github.com:YOUR_ACCOUNT/Temple_Management_System.git
cd Temple_Management_System
```

(For a private repo, add a deploy key: run `ssh-keygen -t ed25519` on the server and add
`~/.ssh/id_ed25519.pub` to the repository's *Deploy keys*.)

**Option B: copy from your computer** (no Git host). From the project folder on your computer:

```bash
rsync -av --exclude node_modules --exclude dist --exclude uploads --exclude .env \
  ./ deploy@SERVER_IP:~/Temple_Management_System/
```

On Windows without rsync, use `scp -r` on a zip of the folder without `node_modules` and `dist`.

---

## 3. Configure

```bash
cd ~/Temple_Management_System
cp .env.production.example .env.production
chmod 600 .env.production
openssl rand -hex 24    # use as POSTGRES_PASSWORD (in both places)
openssl rand -hex 48    # use as JWT_ACCESS_SECRET
nano .env.production
```

Fill in at least:

- `POSTGRES_PASSWORD`, and the same value inside `DATABASE_URL`
- `JWT_ACCESS_SECRET`
- `PLATFORM_OWNER_PASSWORD`: the password of the platform owner account (at least 12 characters).
  The account's email is fixed in `scripts/bootstrap-platform-owner.js`.
- `PLATFORM_OWNER_LOGIN_KEY`: `openssl rand -hex 32`. It forms the owner's private sign-in address
  (step 5).
- `CORS_ORIGINS` and `PUBLIC_WEB_BASE_URL`: the website's address, for example `https://app.example.org`
- `SMTP_*`: the email account that sends password reset links and notifications (Gmail: see the
  notes in the file; use an App Password). Without it, "Forgot password" cannot reach anyone.
  After step 4, check it with
  `docker compose --env-file .env.production -f docker-compose.prod.yml exec api node scripts/send-test-email.js you@example.com`.

The server refuses to start with a weak JWT secret, `OTP_DEV_MODE=true` or an empty `CORS_ORIGINS`,
and `deploy.sh` refuses while any `CHANGE_ME` is left.

---

## 4. Start it

```bash
chmod +x deploy/*.sh
./deploy/deploy.sh
```

This builds the image, starts Postgres and the API, applies the database migrations and waits until
the API reports healthy. Check it:

```bash
curl http://127.0.0.1:3000/health      # {"ok":true}
```

---

## 5. The first login

The demo seed is refused in production, because its passwords are public. Instead, the API creates
the platform owner by itself on its first start: the email from `scripts/bootstrap-platform-owner.js`,
the password from `PLATFORM_OWNER_PASSWORD`. Check the log:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs api | grep platform-owner
# [platform-owner] Created owner@yourdomain.org. Sign in with the password from PLATFORM_OWNER_PASSWORD.
```

The platform owner does **not** use the normal login page (it answers "Invalid email or password"
for that account). Sign in at the secret address instead, and bookmark it:

```
https://app.example.org/access/<PLATFORM_OWNER_LOGIN_KEY>
```

A wrong key shows an ordinary "page not found". Log in there with that email and password. The account is only created when missing, so
a later restart never resets the password; you can delete `PLATFORM_OWNER_PASSWORD` from
`.env.production` after the first login. The platform owner then creates the organisation (trust)
and its Super Admin from the app.

(`scripts/create-platform-owner.js` still adds a further platform owner by hand if ever needed.)

---

## 6. HTTPS with Nginx

```bash
sudo cp deploy/nginx/api.conf /etc/nginx/sites-available/jain-temple-api
sudo sed -i 's/api.example.org/YOUR_API_DOMAIN/' /etc/nginx/sites-available/jain-temple-api
sudo ln -s /etc/nginx/sites-available/jain-temple-api /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d YOUR_API_DOMAIN
```

Certbot sets up HTTPS, the HTTP-to-HTTPS redirect and automatic renewal. Check from your computer:

```bash
curl https://YOUR_API_DOMAIN/health    # {"ok":true}
```

---

## 7. Point the website at it

Build the frontend with the API address:

```bash
VITE_API_URL=https://YOUR_API_DOMAIN npm run build
```

Its address must be listed in `CORS_ORIGINS` in `.env.production`. After changing `.env.production`,
run `./deploy/deploy.sh` again.

---

## 8. Backups (do not skip)

```bash
./deploy/backup.sh       # test once: creates backups/db_*.dump and backups/uploads_*.tar.gz
crontab -e
```

Add this line to back up every night at 02:30 and keep 14 days:

```
30 2 * * * /home/deploy/Temple_Management_System/deploy/backup.sh >> /home/deploy/backup.log 2>&1
```

Also copy `backups/` off the server regularly (for example `rsync` to another machine, or your
provider's snapshots). A backup on the same disk does not survive losing that disk.

**Restore a database backup:**

```bash
C="docker compose --env-file .env.production -f docker-compose.prod.yml"
$C stop api
$C exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backups/db_YYYY-MM-DD_HHMM.dump
$C start api
$C exec -T api tar -xzf - -C /app < backups/uploads_YYYY-MM-DD_HHMM.tar.gz
```

---

## Updating to a new version

```bash
cd ~/Temple_Management_System
./deploy/deploy.sh --pull      # Option A: git pull, rebuild, restart, migrate
```

With Option B, rsync the new code again, then run `./deploy/deploy.sh`.
Take a backup (`./deploy/backup.sh`) before an update that changes the database.

---

## Everyday commands

```bash
C="docker compose --env-file .env.production -f docker-compose.prod.yml"
$C ps                    # status
$C logs -f --tail 100 api   # live API logs
$C restart api           # restart the API
$C down                  # stop everything (data is kept in the Docker volumes)
```

Never run `$C down -v`: `-v` deletes the database and uploaded files.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `deploy.sh` says the API did not become healthy | Read the printed logs. `Refusing to start in production` lists the settings to fix in `.env.production`. |
| `Can't reach database server` | The password in `DATABASE_URL` differs from `POSTGRES_PASSWORD`, or the host is not `db`. |
| Website says it cannot reach the server | `CORS_ORIGINS` must be exactly the website's address (scheme, no trailing slash); run `deploy.sh` after changing it. |
| `413 Request Entity Too Large` on upload | `client_max_body_size` in the Nginx site. |
| Port 3000 already in use on the server | Set `API_HOST_PORT` in `.env.production` and use the same port in the Nginx `proxy_pass`. |
| Changed `POSTGRES_PASSWORD` after the first start | Postgres keeps the password it was first created with. Change it inside the database, or start over with an empty volume. |

Run **one** API container only: login lockouts and scheduled jobs are kept inside that one process.
