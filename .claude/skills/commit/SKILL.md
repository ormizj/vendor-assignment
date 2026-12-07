---
name: commit
description: Commit everything in the working tree as the correct number of atomic Conventional Commits, one per logical change, each with an explicit pathspec and a Why / What / Verification body. Use when changes have accumulated, or when asked to commit the current work properly.
user-invocable: true
argument-hint: [optional grouping hint]
allowed-tools: Read, Grep, Glob, Edit, Bash(git status:*), Bash(git diff:*), Bash(git add --:*), Bash(git commit:*), Bash(git log:*), Bash(git show:*), Bash(git rev-parse:*), Bash(git stash:*), Bash(php artisan test:*), Bash(vendor/bin/pint:*), Bash(vendor/bin/phpstan:*), Bash(npm run:*), Bash(npm test:*), AskUserQuestion
---

# commit: land what's in the tree, split correctly

Work piles up. A working tree often holds two or three logical changes at once: a feature, its tests, a
refactor noticed along the way, and a doc update. Reviewers read the history, so bundling everything into
one commit loses atomicity, and splitting carelessly loses changes. This skill does the split properly.

**It does not write new features or fixes.** The only code it may touch is un-mixing two changes that
landed in one file (step 4). If a change in the tree looks wrong, say so and stop.

## Step 1: Enumerate everything first

```bash
git status --porcelain
git diff
git diff --cached
git log --oneline -10
```

Account for **every** modified, added, deleted and untracked path before proposing anything. Read the full
diff, not just the file list: grouping depends on *what* changed. Use `git log` to match the existing
subject-line style.

## Step 2: Confirm green before the first commit

Run the checks from `.claude/rules/80-workflow.md`, for each part that has changes:

- backend: `php artisan test`, `vendor/bin/pint --test`, `vendor/bin/phpstan analyse --memory-limit=1G`
- frontend: `npm run lint`, `npm run typecheck`, `npm test -- --run`, `npm run build`

Do this before committing, not after. If something fails, report the output and stop: a red tree is not
ready to commit. If a part isn't scaffolded yet, say that its checks were skipped and why.

## Step 3: Propose the commit plan, then wait

Group by **logical change, not by file**. One feature that touched five files is one commit; three changes
in one file are three commits. Tests belong in the same commit as the code they cover.

```
1. feat(discounts): add two-stage DiscountEngine        — backend/app/Discounts/..., backend/tests/Unit/DiscountEngineTest.php, ASSESSMENTS.md
2. feat(api): add POST /api/cart/quote                   — backend/app/Http/..., backend/routes/api.php, .claude/rules/70-api-contract.md
3. chore(frontend): configure eslint and prettier        — frontend/eslint.config.js, frontend/.prettierrc
```

If a grouping is ambiguous, ask with `AskUserQuestion` rather than guessing. Bundling by mistake is the
expensive error.

## Step 4: Un-mix collisions honestly

When one file contains edits for two changes, you can't stage them separately: `git add -p` is interactive
and unavailable. Instead:
1. Keep the second edit's content in the conversation, so it isn't lost.
2. Revert the file to just the first change and commit it.
3. Re-apply the second edit and commit it.

If a clean un-mix isn't possible, commit the changes together and state the coupling explicitly in the body.
Never silently drop or bundle a change.

## Step 5: Check what must never be committed

`.env`, `vendor/`, `node_modules/`, build output and log files must never be committed. `.gitignore` covers
them, but check `git status --porcelain` anyway.

`.claude/`, `.mcp.json`, `CLAUDE.md` and `ASSESSMENTS.md` **are** committed on purpose (ASSESSMENTS.md
D-11). Commit tooling changes in their own `chore(claude): …` or `docs: …` commits, never folded into a
feature.

## Step 6: Commit each group with an explicit pathspec

```bash
git add -- <files-for-this-change>
git commit -m "$(cat <<'EOF'
<type>(<scope>): <imperative summary, ≤ 72 chars>

Why:
<the requirement (ASSIGNMENT.md item) or problem this addresses>

What:
<the notable changes; design choices reference ASSESSMENTS.md D-NN>

Verification:
<which checks or tests ran and passed>
EOF
)" -- <files-for-this-change>
```

Types: `feat`, `fix`, `test`, `refactor`, `docs`, `chore`, `build`.

The pathspec on `git commit` is load-bearing: a bare `git commit` takes the **entire index**. `git add -A`,
`git add .` and `git commit -a` are denied in `.claude/settings.json`. If you find yourself reaching for one,
that's a sign you're about to lose atomicity, not a permission problem to route around.

If a commit introduces a new dependency, its body gives a one-line reason. If it makes a design decision,
the same commit updates `ASSESSMENTS.md`.

## Step 7: Prove the tree is clean

```bash
git log --oneline -<n>
git status --porcelain
```

Report every commit hash with its subject. Then show either an empty `git status`, or a precise list of
what remains uncommitted and why. Never claim everything is committed without showing it.
