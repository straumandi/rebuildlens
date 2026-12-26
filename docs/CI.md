# Using RebuildLens in CI

`rebuildlens compare` is designed to run unattended. It never executes anything from the evidence it reads, needs no hosted service or token, and keeps its machine output stable.

## Output

`compare --json` prints the versioned report on stdout (`schemaVersion: 1`; `rebuildlens schema` prints its JSON Schema). Readers must reject any other version. Diagnostics go to stderr. `--output report.json` writes the same report, and `--output report.html --html` writes a self-contained, escaped HTML copy; neither replaces an existing file.

Reports contain task identity, cache status, hashes, input paths and fingerprints, dependency edges and timing. They name changed environment variables and global files, but never contain command text, environment values or global input values. Package names, task names and input paths can still be sensitive, so review them before uploading a report from a private repository to somewhere public. Capture bundles additionally keep the **unredacted** native `turbo-summary.json`; do not upload bundles as artifacts unless that is acceptable.

## Exit codes

| Code | `compare` meaning                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------ |
| 0    | Both builds were compared. Cache misses are normal build outcomes and do not fail the job by default.  |
| 1    | Tasks matched the explicit `--fail-on` policy (listed on stderr). The report is still printed/written. |
| 2    | Invalid, incomplete or incomparable evidence (for example different Turbo versions), or a failure.     |

`--fail-on` chooses the policy; the default is `none`.

| Policy       | Fails when                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| `none`       | Never (default).                                                                                            |
| `regression` | A task that was reused (`HIT`) in the first build executed (`MISS`).                                        |
| `miss`       | A matched task with a known successful before outcome (`HIT`/`MISS`) executed (`MISS`) in the second build. |

Unmatched tasks, failed tasks and unknown cache statuses never match a policy: missing evidence is not treated as a regression.

## GitHub Actions example

This job builds the pull request's base commit and then its head commit in the same runner, so the second build can reuse the first build's local Turbo cache, and uploads the comparison as an artifact. It needs only read access to the repository. Adjust the install step and build command to your project, and download the RebuildLens release archive you verified instead of building it.

```yaml
name: rebuild-evidence
on: pull_request
permissions:
  contents: read
jobs:
  compare:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: pnpm
      - name: Install RebuildLens
        run: |
          curl -fsSLO "https://github.com/straumandi/rebuildlens/releases/download/v0.3.1/rebuildlens-0.3.1-x86_64-unknown-linux-gnu.tar.gz"
          curl -fsSLO "https://github.com/straumandi/rebuildlens/releases/download/v0.3.1/rebuildlens-0.3.1-x86_64-unknown-linux-gnu.SHA256SUMS"
          curl -fsSLO "https://github.com/straumandi/rebuildlens/releases/download/v0.3.1/rebuildlens-0.3.1-x86_64-unknown-linux-gnu.cdx.json"
          sha256sum -c rebuildlens-0.3.1-x86_64-unknown-linux-gnu.SHA256SUMS
          tar -xzf rebuildlens-0.3.1-x86_64-unknown-linux-gnu.tar.gz
          echo "$PWD/rebuildlens-0.3.1-x86_64-unknown-linux-gnu/bin" >> "$GITHUB_PATH"
      - name: Build the base commit
        run: |
          mkdir -p "$RUNNER_TEMP/captures"
          git checkout --quiet "${{ github.event.pull_request.base.sha }}"
          pnpm install --frozen-lockfile
          rebuildlens record --output "$RUNNER_TEMP/captures/base" --trust -- pnpm turbo run build
      - name: Build the pull request
        run: |
          git checkout --quiet "${{ github.event.pull_request.head.sha }}"
          pnpm install --frozen-lockfile
          rebuildlens record --output "$RUNNER_TEMP/captures/head" --trust -- pnpm turbo run build
      - name: Compare
        run: |
          rebuildlens compare "$RUNNER_TEMP/captures/base" "$RUNNER_TEMP/captures/head" \
            --output "$RUNNER_TEMP/rebuildlens.json" --json > /dev/null
          rebuildlens compare "$RUNNER_TEMP/captures/base" "$RUNNER_TEMP/captures/head" \
            --output "$RUNNER_TEMP/rebuildlens.html" --html
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: rebuildlens-comparison
          path: |
            ${{ runner.temp }}/rebuildlens.json
            ${{ runner.temp }}/rebuildlens.html
          if-no-files-found: ignore
```

Notes:

- Only the redacted report is uploaded, not the capture bundles with raw summaries.
- Add `--fail-on regression` to the first `compare` to make lost cache reuse fail the job. Leave it off while you learn what normal looks like for your project.
- `record` exits with the build's own code when the build fails, so a broken base commit stops the job before the comparison. Use `continue-on-error` on that step if you still want a partial comparison.
- Pin third-party actions to reviewed commit SHAs, as this repository's own workflows do. The versions above are examples.
- No `GITHUB_TOKEN` write permission, hosted service or remote cache is required. Remote cache configuration is not observed by RebuildLens.

To inspect the result locally, download the artifact and open `rebuildlens.json` with **Open report** in `rebuildlens demo` or any local session; it is shown as saved, offline evidence.
