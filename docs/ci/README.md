# CI workflow (pending)

`github-actions-ci.yml` runs `pnpm typecheck`, `pnpm test` and `pnpm build` on pull requests and
pushes to `main`. It lives here because the token that opened the launch-readiness PR could not
create files under `.github/workflows/` (GitHub requires the `workflow` OAuth scope for that).

To turn it on, from a session whose GitHub token has the `workflow` scope
(`gh auth refresh -h github.com -s workflow`):

```bash
mkdir -p .github/workflows
git mv docs/ci/github-actions-ci.yml .github/workflows/ci.yml
git rm docs/ci/README.md
git commit -m "ci: enable GitHub Actions workflow"
git push
```
