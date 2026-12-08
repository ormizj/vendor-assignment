# Workflow

## Definition of done
Run these checks for every part you changed. Report the actual result; never claim a pass you didn't see.

| Part | Commands |
|---|---|
| backend | `php artisan test`, `vendor/bin/pint --test`, `vendor/bin/phpstan analyse --memory-limit=1G` |
| frontend | `npm run lint`, `npm run typecheck`, `npm test -- --run`, `npm run build` |
| e2e (`cd e2e`), after any change to behaviour in `backend/` or `frontend/`, or to `e2e/` itself | `npm run lint`, `npm run typecheck`, `npm test` |

- The e2e suite starts its own servers and database (ASSESSMENTS.md D-51), so it runs while your dev
  servers are up. A new behaviour gets an e2e test tagged with the decision or requirement it proves.
- After any UI change, also smoke-test the full flow in a browser with the **Playwright MCP**: products → cart →
  review (quote) → submit → order view. Check that `NotifyVendorJob` log lines appear in
  `backend/storage/logs/laravel.log` after running the queue worker.

## Commits
- Use atomic **Conventional Commits**, one logical change per commit, such as `feat(discounts): …`,
  `test(orders): …` or `docs: …`. Use the `/commit` skill when work has piled up.
- Stage with an explicit pathspec (`git add -- <paths>`, `git commit … -- <paths>`). `git add -A`,
  `git add .` and `git commit -a` are denied in `.claude/settings.json`. Don't work around that.
- Commit bodies explain **why**, not just what. A new dependency needs a one-line reason.
- A commit that makes a design decision also updates `ASSESSMENTS.md`.
- Never commit `.env`, `vendor/`, `node_modules/` or build output. `.claude/`, `.mcp.json` and `CLAUDE.md`
  **are** committed on purpose (ASSESSMENTS.md D-11).

## Documentation
- Keep `README.md` current with:
  - prerequisites and setup steps for the backend, the frontend and the queue worker
  - how to run the tests
  - where the vendor-notification log appears
  - a short summary of the discount policy, with a link to `ASSESSMENTS.md`
- Keep `docs/BACKEND-ARCHITECTURE.md` in step with the backend code, in the same commit as the change it
  describes.
- `ASSESSMENTS.md` is the decision log. Add an entry with the next `D-NN` number whenever you make a choice
  that a reviewer might question.
