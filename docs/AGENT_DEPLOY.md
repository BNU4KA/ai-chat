# Agent guide for publishing AI Chat

Production is [chat.agent-gabena.site](https://chat.agent-gabena.site).
Use the personal GitHub remote for BNU4KA/ai-chat. The existing GitHub Actions
deploy key handles the VPS connection. Keep SSH keys and server environment
files out of Git, logs and chat. Never copy a development environment to the VPS.
Only publish with explicit owner authorization. A push to master can deploy.

## 1. Prepare the release

Use the repository Node and pnpm pins. Review AGENTS.md, the latest PROGRESS
entries and both workflows. Check that the local branch is master and the
fetched remote tip is its ancestor. Resolve divergence before publishing.

```bash
git fetch origin master
git status --short --branch
git remote get-url origin
git merge-base --is-ancestor origin/master HEAD
git diff --stat origin/master
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
# Set DATABASE_URL to an isolated local test database first.
pnpm test:integration
git diff --check
```

Run relevant Playwright scenarios with synthetic data. Review and stage
specific files. Check the staged diff for secrets and unrelated edits.

## 2. Choose the release scope

- **Web only** — use a regular commit subject. A successful push CI triggers
  Deploy web for that SHA. The API and worker keep running.
- **API, worker and web** — use the exact prefix `[runtime] ` on the **tip
  commit subject**. Use this for backend or shared runtime changes. The workflow
  checks the current master SHA and runs `deploy/update-runtime.sh` on the VPS.
  A merge or squash changes the subject, so check the final commit.
- **Database** — compare the live migration ledger with `supabase/migrations`.
  Only 0020 and 0021 may be pending in this version. Review later migrations,
  compatibility, backup and rollback before updating the script. It rejects
  any other difference. Never point integration tests at production.
- **Native** — this workflow does not update installed iOS or Android apps.

For a full release with reviewed changes already staged, run the following
commands. If all changes are committed and the tip lacks the prefix, use
`git commit --allow-empty -m "[runtime] Publish reviewed release"` instead
of the first command. Do not rewrite shared history.

```bash
git commit -m "[runtime] Publish reviewed release"
git status --short --branch
git log -1 --format='%H %s'
git diff --check origin/master..HEAD
git push origin master
git ls-remote origin refs/heads/master
```

## 3. Verify both jobs and the public site

Follow [Actions](https://github.com/BNU4KA/ai-chat/actions) for the pushed SHA.
Check CI and then Deploy web. A skipped job is not a deployment. For a full
release, look for the notice confirming the release ID, API and worker working
directories, public readiness and matching web revision. Avoid overlapping pushes.

```bash
site=https://chat.agent-gabena.site
test "$(curl -fsS "$site/revision.txt")" = "$(git rev-parse HEAD)"
curl -fsS "$site/health/ready"
curl -fsS -o /dev/null -w '%{http_code}\n' "$site/sign-in"
curl -sS -o /dev/null -w '%{http_code}\n' "$site/v1/profile"
```

Expect database and queue ok, sign-in 200 and anonymous profile 401.
Record the commit, run URLs, release ID and any unverified checks. Never
infer runtime version from the web revision alone.

## 4. Recovery

The full updater keeps the previous release directories and records both
symlink targets in `/var/backups/ai-chat/pre-<release>/previous` beside a
verified PostgreSQL dump and compressed objects archive. It waits for idle
runs before restarting both services. Failed restart or verification triggers
application rollback. Database migrations remain applied.

On failure, check the failing phase and current symlinks before retrying.
With authorized VPS access an operator can restore the two recorded paths
using `ln -sfnT` on `/opt/ai-chat/current` and `/srv/ai-chat/current`, restart
`ai-chat-api ai-chat-worker`, then repeat health checks. Review database
compatibility first. Never restore over newer production data automatically.
Keep the live Caddy configuration, server environment and object directory intact.
The legacy installer targets the original hostname and is unsuitable for this site.
