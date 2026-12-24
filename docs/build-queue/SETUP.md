# Build Queue: one-time setup

The Build Queue lets you paste a messy list of ideas for a project, have Claude split it into clean prompts, tick the ones you want, and push them to **Claude Code running in GitHub Actions**. One push = one workflow run = one pull request. You review and merge the PR yourself.

Only the owner (Matt) sees the Build Queue. It's under **Settings → Projects → Build Queue**.

**Business vs personal:** some of your repos are personal and some belong to Head Above Digital. A fine-grained GitHub token belongs to one owner (your personal account *or* one organisation), so use **one token per scope** and never one that covers both. Memento uses a single token (`GITHUB_BUILD_TOKEN`): make it for the account whose repos you want to build, grant it only the repos you choose to link, and you decide which repos to link. Building business repos as well would need a second token (and should live with your business accounts), so that isn't set up here.

## 1. Add the workflow to each repo you want to build

1. In the target repo, create `.github/workflows/memento-claude.yml` with the contents of [`memento-claude.yml`](memento-claude.yml) from this folder. Commit it to the repo's **default branch** (GitHub only lets you start workflows that exist there).
2. In that repo: **Settings → Actions → General → Workflow permissions**: choose **Read and write permissions** and tick **Allow GitHub Actions to create and approve pull requests**. Save. (Without this tick the last step can't open the PR.)

Note: pull requests opened with the built-in `GITHUB_TOKEN` don't start other workflows (such as the repo's CI) by themselves. Push an empty commit to the PR branch, or close and reopen the PR, to run CI on it.

## 2. Give the workflow your Claude subscription

1. On the Mac, in Terminal: `claude setup-token` (Claude Code must be installed and you signed in with your Claude account). It prints a long-lived token.
2. In the target repo: **Settings → Secrets and variables → Actions → New repository secret**. Name: `CLAUDE_CODE_OAUTH_TOKEN`. Paste the token. Save.
   Do this for each repo you link (or once as an organisation secret for a business org).

## 3. Make the GitHub token Memento uses

1. GitHub (signed in to the account that owns the repos): **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Name: `Memento Build Queue`. Expiration: your choice (Memento says so when it stops working).
3. **Repository access: Only select repositories** → pick exactly the repos you'll link in Memento.
4. **Repository permissions** (everything else stays "No access"):
   - **Actions: Read and write** (start the workflow, read its runs)
   - **Contents: Read-only** (read the repo's default branch)
   - **Pull requests: Read-only** (find the PR the run opened)
   - Metadata: Read-only is added automatically.
5. Generate and copy the token (it's shown once).

## 4. Put the token in Vercel

1. Vercel → the Memento project → **Settings → Environment Variables → Add**.
2. Key: `GITHUB_BUILD_TOKEN`, value: the token, environments: **Production** (and Preview if you test there). Mark it **Sensitive**.
3. Redeploy (env changes apply on the next deployment).

Memento only sends this token to `api.github.com`; it is never shown in the app, logged or returned.

## 5. Link the project in Memento

1. **Settings → Projects**: add the project if it isn't there.
2. **Build Queue → the project → GitHub repo**: enter `owner/name` (e.g. `mvanhalteren23/surf-game`). Leave the branch empty to use the repo's default branch. Save.
3. Paste ideas → **Split into prompts** → edit, drag to reorder, delete → tick → **Push to Claude Code**.

Status (Queued / Running / PR ready / Didn't finish) updates whenever you open the Build Queue screen or tap **Refresh**. Memento never polls GitHub in the background.
