# Releasing

Issue #6. Nothing here publishes on its own: the Release workflow creates at most a **draft** GitHub release, and only when the owner runs it from a version tag with `publish` checked. Publishing that draft, npm packages, crates or the project site are separate owner decisions.

## What a release contains

One archive per required platform, built natively on that platform:

| Platform (owner decision, 18 October 2026) | Target triple              | Built and smoke-tested on                       |
| ------------------------------------------ | -------------------------- | ----------------------------------------------- |
| macOS on Apple Silicon                     | `aarch64-apple-darwin`     | `macos-15` runner; locally on macOS 27 arm64    |
| Linux x64 (glibc)                          | `x86_64-unknown-linux-gnu` | `ubuntu-24.04` runner (every PR, `browser` job) |

Windows, Intel macOS, musl and other architectures are not built or advertised until they are validated. `tools/package.mjs` refuses other hosts.

```text
rebuildlens-<version>-<target>/
  bin/rebuildlens
  share/rebuildlens/web/                          production browser UI
  share/rebuildlens/examples/demo-report.json     recorded real Turbo 2.10.13 comparison (`demo`)
  share/rebuildlens/examples/turbo/before.json    the real run summaries it was recorded from
  share/rebuildlens/examples/turbo/after.json
  sbom.cdx.json                                   CycloneDX inventory: Rust crates, UI bundle
  LICENSE  README.md  THIRD_PARTY_NOTICES.md
```

Next to each archive: `<name>.cdx.json` (the same inventory) and `<name>.SHA256SUMS` covering both.

The binary finds its assets in `../share/rebuildlens` relative to its own resolved path, so symlinking `bin/rebuildlens` into `PATH` works. In a source checkout it uses the repository. `APP_ASSETS` may point at a share directory or a checkout root explicitly. Release builds remap the checkout and home directory out of embedded panic locations, and the smoke test checks the binary for them.

### Prerequisites for users

- Comparing summaries, exports and the inspector need **nothing else**: no Node, Rust, pnpm or Turbo. Users produce the summaries with their own Turbo 2.x (`turbo run <task> --summarize`); RebuildLens never runs it.
- Linux archives are built on Ubuntu 24.04 and need glibc 2.34 or newer. `pnpm smoke:npm` fails on Linux if the program starts to require a newer one. Functions from newer versions are optional; before glibc 2.39 Linux prints a harmless "weak version" warning about them.

### Install, verify and uninstall

```sh
shasum -a 256 -c rebuildlens-0.3.3-aarch64-apple-darwin.SHA256SUMS   # Linux: sha256sum -c
tar -xzf rebuildlens-0.3.3-aarch64-apple-darwin.tar.gz -C ~/.local/opt
ln -s ~/.local/opt/rebuildlens-0.3.3-aarch64-apple-darwin/bin/rebuildlens ~/.local/bin/rebuildlens
rebuildlens demo
```

Uninstall by removing the extracted directory and the symlink. RebuildLens writes nothing to the home directory or the installation; a read-only installation works.

## Building and checking an archive

```sh
pnpm install --frozen-lockfile
pnpm package          # cargo build --release --locked, pnpm build:web, stage, archive, inventory, checksums
pnpm smoke:package    # verify the archive as a user receives it
```

`pnpm smoke:package` checks the published checksum before extracting, extracts into a path with spaces and non-ASCII characters, and runs from an unrelated directory with a `PATH` that has no Node, Rust, pnpm, Turbo or checkout. It covers `--version`, `--help`, schema JSON, `compare` of the bundled real Turbo summaries with JSON and HTML export, rejection of a non-summary input, the packaged UI with an authenticated live session, a read-only installation, and uninstall without residue in `HOME`.

## Choice of release tooling

| Option                                                | Fit                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Small Node scripts + one manual workflow (chosen)** | The archive must carry the UI build and versioned examples, and all three Lens repositories share one packaging and smoke design. Two scripts reuse the existing Node/pnpm/cargo toolchain, run identically locally and in CI, and keep publication behind an explicit owner input.                                                                                                                                                          |
| cargo-dist (`dist`)                                   | Strong for pure Rust binaries: archives, checksums, installers, npm wrappers and GitHub Releases. Here it would still need custom steps for the UI and examples, generates and owns its release workflow (which would be the second source of truth beside the hash-checked engineering standard), and its shell/PowerShell installers are remote install scripts the issue rules out. Reconsider when npm launchers are actually published. |
| release-plz                                           | Automates versioning, changelogs and crates.io publishing from conventional commits. No crates.io release is planned and versions are owner-chosen; it does not build binaries.                                                                                                                                                                                                                                                              |
| GoReleaser                                            | Mature archive/checksum/SBOM pipeline, but Rust support goes through cargo-zigbuild and adds a Go-ecosystem tool and its configuration for two targets.                                                                                                                                                                                                                                                                                      |

Provenance: 0.1.0 was built while the repository was private, where GitHub artifact attestations were not available, so it relies on SHA256 checksums plus the CycloneDX inventory. Later releases also carry a signed GitHub build attestation for every asset. It proves which repository, workflow and commit built the file, which a checksum from the same page cannot. Check a downloaded archive with the GitHub CLI:

```sh
gh attestation verify rebuildlens-<version>-<target>.tar.gz --repo straumandi/rebuildlens \
  --signer-workflow straumandi/rebuildlens/.github/workflows/release.yml
```

The draft-release job creates the attestations after it verifies the checksums, and stops before creating a draft if signing fails. The package job has no signing permission, because it installs dependencies and runs build scripts. The attestations are public and permanent, also for a draft that is later deleted.

## npm packages

`pnpm package:npm` turns finished release archives into npm packages. They contain the same program, byte for byte:

| Package                                | Content                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `@straumandi/rebuildlens`              | A small launcher, which starts the program from the package for this computer |
| `@straumandi/rebuildlens-darwin-arm64` | The program for macOS on Apple Silicon                                        |
| `@straumandi/rebuildlens-linux-x64`    | The program for Linux x64 with glibc                                          |

- The platform packages are optional dependencies with `os`, `cpu` and `libc`, so npm, pnpm, Yarn and Bun install only the matching one. There are no install scripts, because pnpm and Bun block them.
- The scope is the owner's npm account, so nobody else can publish under it. A separate scope for each product would need three npm organizations.
- `pnpm smoke:npm` serves the packages from a registry on this computer, runs and installs them, talks to the MCP server and stops the program through the launcher. Add `--with npm,pnpm,yarn,bun` to test all four package managers. Pull requests test npm.

**Publish npm packages (manual)** (`.github/workflows/npm.yml`) downloads the published GitHub release, verifies its attestations, builds and tests the packages, and publishes them if `publish` is checked. npm accepts this workflow through [trusted publishing](https://docs.npmjs.com/trusted-publishers), so the repository has no npm token, and npm shows the provenance of each version.

npm can trust a workflow only for a package that exists. So the owner publishes the first version by hand, with the packages that the workflow built without `publish`. After `npm trust`, the workflow has to publish a version within two days, or npm drops the setting:

```sh
npm login
gh run download <run-id> --name npm-packages --dir npm-packages
for file in $(jq --raw-output '.[].file' npm-packages/packages.json); do
  npm publish "./npm-packages/$file" --access public
done
for name in $(jq --raw-output '.[].name' npm-packages/packages.json); do
  npm trust github "$name" --file npm.yml --repo straumandi/rebuildlens --allow-publish
done
```

## MCP Registry

The [MCP Registry](https://registry.modelcontextprotocol.io) is the public list from which editors and other directories take MCP servers. The entry is `io.github.straumandi/rebuildlens`, described by `npm/server.json`. It only points to the npm package. The registry accepts it because `mcpName` in the package names the same server.

**Publish in the MCP Registry (manual)** (`.github/workflows/mcp-registry.yml`) adds the version and validates the entry, and publishes it if `publish` is checked. It logs in as this repository, so there is no token. To update `mcp-publisher`, first verify the signature of the new version, then change the version and the checksum in the workflow.

## Release procedure (owner)

1. Choose the version. Update `version` in `package.json`, `crates/rebuildlens/Cargo.toml`, `claude-directory/.claude-plugin/plugin.json`, `.antigravity-plugin/plugin.json`, `skills/.claude-plugin/plugin.json`, `skills/.cursor-plugin/plugin.json` and `gemini-extension.json` (in the last three twice: also in `args`; also in `args` of `mcp_config.json`; they must match; packaging or `pnpm check` fails otherwise), run `cargo build` to refresh `Cargo.lock`, and move the `Unreleased` notes in `CHANGELOG.md` under the version.
2. Merge that change through the normal PR gate.
3. Tag the merge commit `v<version>` and push the tag.
4. Run **Release archives (manual)** on the tag with `publish` checked. It builds and smoke-tests both archives, verifies the checksums again and then creates a **draft** release with all assets. Any failure means no draft. Leave `publish` unchecked to try the build without a draft.
5. Review the draft (assets, checksums, notes) and run `gh attestation verify` on both archives, then publish it.
6. Run **Publish npm packages (manual)** on `main` with `publish` checked. A version on npm can't be replaced, so publish it only after the GitHub release. Do it soon: the Claude Code plugin on `main` already asks for this version. npm can take a few minutes to show a new version, and longer for a new package, even after the workflow has passed.
7. Run **Publish in the MCP Registry (manual)** on `main` with `publish` checked. It waits up to 20 minutes for the version on npm.

### Rollback

- A draft can be deleted freely.
- A published GitHub release with a defect: edit it back to a draft or delete it, and publish a fixed patch version. Never replace assets under an existing version or move a published tag.
- npm: `npm deprecate @straumandi/rebuildlens@<version> "<reason>"` and publish a fixed patch version. `npm unpublish` works only for a short time and only for an immediate safety problem.
- MCP Registry: publish a fixed version. A version can be marked as deprecated or deleted with `mcp-publisher status`.
- crates.io, if used later: `cargo yank --version <version>`.

## Package integrity and source identity

The smoke test verifies the archive **and** its `.cdx.json` sidecar against the
same `SHA256SUMS` before extraction. It then requires the embedded inventory to
match the sidecar exactly and checks the application name/version, target and
source metadata. The inventory records `sourceCommit`, `sourceTree` and
`sourceDirty`. When dirty is true, the commit/tree describe the base only; do
not publish that archive. Build the final reviewed commit from a clean checkout. The manual release workflow enforces this with `LENS_RELEASE_CLEAN=1`; dirty development packages cannot pass that gate.

Every extracted regular file is audited for the builder's checkout/home paths,
including docs, examples and package-manager shims. The audit rejects symlinks
and bounds file count, depth and bytes. This is a build-path check, not a general
secret scanner or proof of arbitrary captured evidence. The separate pinned
Gitleaks source/history scan remains required. Checksums verify integrity, not
authenticity; these archives are not signed or notarized.
