#!/usr/bin/env bash
# Existing self-hosted site only. Leave Caddy, systemd units and secrets untouched.
set -Eeuo pipefail
[[ $EUID == 0 && $1 =~ ^[0-9]{8}T[0-9]{6}Z$ && $2 =~ ^[a-f0-9]{40}$ ]]
release=$1
sha=$2
root=/opt/ai-chat
target="$root/releases/$release"
web="/srv/ai-chat/releases/$release"
old=$(readlink -e "$root/current")
oldweb=$(readlink -e /srv/ai-chat/current)
[[ -d $old && -d $oldweb && ! -e $target && ! -e $web ]]
export PATH="$root/toolchain/node/bin:$root/toolchain/pnpm/bin:$PATH"
exec 9>/run/ai-chat-release.lock
flock -n 9
phase=preflight
switching=false
rollback() {
  trap - ERR
  echo "::error::AI Chat deployment failed during $phase (line $1)"
  if $switching; then
    ln -sfnT "$old" "$root/current"
    ln -sfnT "$oldweb" /srv/ai-chat/current
    systemctl restart ai-chat-api ai-chat-worker
  fi
  exit 1
}
trap 'rollback $LINENO' ERR
systemctl is-active --quiet ai-chat-api
systemctl is-active --quiet ai-chat-worker
curl -fsS --max-time 5 http://127.0.0.1:3001/health/ready >/dev/null
test "$(df -Pm /opt | awk 'NR==2 {print $4}')" -gt 1024
install -d -m 0750 -o root -g aichat "$target"
install -d -m 0755 "$web"
tar -xzf runtime.tgz -C "$target" --no-same-owner
tar -xzf web.tgz -C "$web" --no-same-owner
chmod -R a+rX "$web"
cd "$target"
phase=dependencies
pnpm install --prod --frozen-lockfile --ignore-scripts --reporter=append-only
printf '%s\n' "$sha" > REVISION
chown -R root:aichat "$target"
chmod -R g+rX,o-rwx "$target"
runuser -u aichat -- node --input-type=module <<'JS'
import {createRequire} from 'node:module';
const require = createRequire(process.cwd()+'/packages/integrations/package.json');
await require('sharp')({create:{width:1,height:1,channels:3,background:'white'}}).jpeg().toBuffer();
await import('./packages/agent-runtime/src/execute.ts');
JS
phase=database
db=$(node --env-file=/etc/ai-chat/server.env --input-type=module <<'JS'
const url = new URL(process.env.DATABASE_URL);
if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
    !['','5432'].includes(url.port) || !/^\/[A-Za-z0-9_-]+$/.test(url.pathname)) process.exit(1);
console.log(url.pathname.slice(1));
JS
)
sql() { (cd / && runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -At -d "$db" -c "$1"); }
sql 'select id from schema_migrations order by id' > applied.txt
ls supabase/migrations/*.sql | sed 's@.*/@@' | LC_ALL=C sort > expected.txt
# Only these additive/policy changes were reviewed for this deployment.
grep -vE '^(0020_draft_visibility|0021_short_replies)\.sql$' expected.txt > baseline.txt
grep -vE '^(0020_draft_visibility|0021_short_replies)\.sql$' applied.txt | cmp - baseline.txt
phase=backup
backup="/var/backups/ai-chat/pre-$release"
install -d -m 0700 "$backup"
(
  umask 077
  cd /
  runuser -u postgres -- pg_dump -Fc -d "$db" > "$backup/postgres.dump"
  pg_restore -l "$backup/postgres.dump" >/dev/null
  tar -C /var/lib/ai-chat -czf "$backup/objects.tar.gz" objects
  gzip -t "$backup/objects.tar.gz"
  printf '%s\n' "$old" "$oldweb" > "$backup/previous"
)
phase=migrations
if ! cmp -s applied.txt expected.txt; then
  # The application migration runner records each file in its own transaction.
  PGOPTIONS='-c lock_timeout=5s' node --env-file=/etc/ai-chat/server.env packages/database/src/migrate.ts > "$backup/migrate.log" 2>&1
fi
sql 'select id from schema_migrations order by id' | cmp - expected.txt
phase=drain
for attempt in {1..60}; do
  active=$(sql "select count(*) from runs where status in ('queued','running')")
  if [[ $active == 0 ]]; then break; fi
  sleep 5
done
test "$active" = 0
phase=restart
switching=true
ln -sfnT "$target" "$root/current"
systemctl restart ai-chat-api ai-chat-worker
ready=false
for attempt in {1..30}; do
  if curl -fsS --max-time 5 http://127.0.0.1:3001/health/ready >/dev/null 2>&1; then ready=true; break; fi
  sleep 2
done
test "$ready" = true
phase=verify
# Keep lazy imports working in tabs running the preceding release. Do not
# carry inherited symlinks into later releases or replace current files.
if [[ -n $oldweb && -d "$web/_expo/static/js/web" ]]; then
  for chunk in "$oldweb"/_expo/static/js/web/*-*.js; do
    dest="$web/_expo/static/js/web/${chunk##*/}"
    [[ -f $chunk && ! -L $chunk && ! -e $dest ]] || continue
    ln -s "$chunk" "$dest"
  done
fi
ln -sfnT "$web" /srv/ai-chat/current
sleep 5
for service in ai-chat-api ai-chat-worker; do
  systemctl is-active --quiet "$service"
  pid=$(systemctl show -p MainPID --value "$service")
  test "$(readlink -e "/proc/$pid/cwd")" = "$target"
done
site=https://chat.agent-gabena.site
curl -fsS --max-time 10 "$site/health/ready" >/dev/null
test "$(curl -fsS --max-time 10 "$site/revision.txt")" = "$sha"
test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$site/v1/profile")" = 401
echo "::notice::AI Chat API, worker and web verified $release at $sha"
