# Turbo explanation semantics and native regression corpus

This comparison concerns the **outer Turbo task cache**. It does not observe CI
restore/storage availability, inner Next.js caches, runtime caching or changed
output bytes. Imported evidence never executes commands. The manifest/completeness/
comparability parser is separate #8 work; this PR changes only explanation rules
and their corpus. The committed native recording uses Turbo **2.10.13**, summary **1**.
The executable corpus verifies the exact producer in `package.json` (currently
**2.11.11**) against the same semantic oracles without rewriting that recording.
The declared-variable cases run in the executable corpus only; they postdate the recording.
Other 2.x versions accepted by the parser are not established by these runs.

## Stable vocabulary and precedence

The existing Rust Rule enum/generated browser union is unchanged. The UI uses a
positive reused treatment and an investigation treatment for other findings; amber
is not proof of a defect or a quantified severity. No new severity field or CI
exit convention is invented here.

| Rule             | Meaning and evidentiary limit                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| unmatched        | An exact native task ID occurs in only one capture; never guess a rename                                                                                                |
| reused           | Native HIT wins over changed metadata; contradictory nonzero execution metadata produces a warning                                                                      |
| failed           | A non-hit task has an actual nonzero exit; failure is separate from cache cause                                                                                         |
| unknown          | Unrecognized outcome or missing/invalid completion status (exit code and timestamps)                                                                                    |
| changed-input    | Complete paired native input maps contain a different fingerprint; no file text or unique cause inferred                                                                |
| changed-metadata | Known paired external-dependency fingerprints, task definitions, declared environment variables or captured upstream edges differ; absent fields are not differences    |
| missing-evidence | A non-hit task lacks a usable task hash or file input map in either build; missing evidence is not a changed/unchanged value ([capture evidence](CAPTURE.md))           |
| upstream-link    | A persistent captured non-self edge links two known different upstream hashes and this task key changed; correlation is not changed output bytes or a unique root cause |
| changed-key      | Two known task keys differ without finer supported evidence; cause unknown                                                                                              |
| same-key-miss    | Native MISS with two equal known task hashes; eviction, storage availability/permissions and remote entries remain unknown                                              |

Status precedence is unmatched, native HIT, native failure, unavailable outcome,
known paired input/metadata differences, missing evidence, then the key-based rules.
Independent known differences remain displayed on an unknown/HIT/failed finding. A missing prior or
current hash cannot create a changed key or upstream link. A known paired input change still
explains a miss when a hash is absent; the missing hash stays visible as a
per-task warning. New/deleted edges are
visible changed-metadata differences; only edges present in both captures support
an upstream link. Cycles do not trigger recursive cause traversal or invent propagation.

Turbo records each declared (`env`) and framework-inferred variable as `NAME=<sha256>`,
and leaves an unset variable out. The report names a variable whose recorded value
differs and shows only "previous", "changed" or "not set". It never includes the
value hash, because a short value can be guessed from it. If either build's list is
missing or has another form, no variable is reported and the cause stays unknown.
Undeclared variables are not in the key, so they cannot be reported.
Changed global files, `globalEnv` variables and `engines` are named in the report's
global-metadata warning; the task finding stays changed-key, because other global
inputs may also differ.

Ordering is deterministic: non-reused tasks first, tasks with recorded changes
first within that group, then exact task ID lexicographically. Input array order
never controls priority. Durations are observed milliseconds (end minus start),
not saved wall-clock time; reversed timestamps are unavailable. Parallel task
costs cannot be summed as a build-time saving. Each task contributes at most one
combined warning, preserving the report's warning-count bound.

## Reproduce real native evidence

```sh
pnpm install --frozen-lockfile
cargo build --locked
pnpm test:adapter
node scripts/test-turbo-semantics.mjs --record --alt-node <bin directory of a second Node>
```

The normal adapter check is non-mutating: it creates and deletes only an owned
temporary workspace and its local cache, and never rewrites committed examples.
The explicit --record form writes the sanitized native corpus under
[docs/evidence/turbo-semantics](evidence/turbo-semantics/native-cases.json).
The existing three-build/six-task corpus remains, including real upstream links.

The expanded fixture uses one npm-workspace package/lockfile v3 and an explicit
small compiler script. One external package (is-number) exists only as a lockfile
entry; nothing is downloaded or installed, because Turbo hashes the lockfile. Turbo is the installed
pinned 2.10.13 binary. Commands have time/output budgets. The harness clears inherited
Turbo team/token variables, requests local cache only (native --force cannot be
combined with --cache), and interrupts only its own process group. It never forces,
deletes outputs or cleans a user's project/cache.

| Controlled native case              | Oracle / expected observation                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Baseline / unchanged                | First MISS, unchanged HIT; engine reused                                                                                  |
| Explicit output removal             | Native HIT restores dist/index.js; output bytes checked                                                                   |
| Forced outer run                    | Same key MISS while the controlled inner compiler logs HIT; engine same-key-miss with unknown cause                       |
| Source edit                         | Native input hash difference and changed-input                                                                            |
| Global file edit                    | Native key difference without per-task file change; changed-key, not a fabricated global root cause                       |
| Task output configuration edit      | Captured known task definition difference; changed-metadata                                                               |
| Workspace lock package-version edit | For this precise fixture, key stays equal and native HIT/reused; a workspace version is not an external dependency        |
| External dependency lock edit       | Locked is-number 7.0.0 → 7.0.1 changes the native per-task external-dependency hash and key; MISS, changed-metadata       |
| Declared runtime pin edit           | .node-version listed in globalDependencies, 24 → 26: native key change; changed-key with a global-metadata warning        |
| Declared engines edit               | Root package.json engines added: native key change; changed-key, cause not guessed                                        |
| Declared variable edit / unset      | `env: ["API_URL"]`, value changed, then unset: MISS, changed-metadata naming API_URL; the value hash is not in the report |
| Undeclared variable                 | Same key, native HIT; reused with no reported change                                                                      |
| Global variable edit                | `globalEnv` value set: MISS; changed-key, with the variable named in the global-metadata warning                          |
| Undeclared toolchain edit           | A file the build reads outside declared inputs changes; same key, native HIT replays the old toolchain output; reused     |
| Undeclared runtime switch           | Recorded with --alt-node only: build run under another Node; same key, HIT replays the old runtime output; reused         |
| cache:false / repeat                | Native MISS without forced storage/eviction inference                                                                     |
| Compiler implementation source edit | Recorded build.mjs input fingerprint changes; not a claim every runtime/toolchain version is tracked                      |
| Declared output not produced        | Native follow-up HIT remains reused; log-only cached task is not guessed to have produced bytes                           |
| Failed build                        | Actual task exit7, distinct failed finding                                                                                |
| No-script task                      | Omitted from native task records; absence is not a hit                                                                    |
| Real SIGINT                         | Turbo may exit0 while retaining an empty task summary; rejected as incomplete evidence, not a completed comparison        |

The nested-cache counterexample is this fixture's explicitly observed compiler
cache, **not Next.js**. It proves an outer task MISS does not imply inner cache
failure. Standalone Next.js feasibility is recorded separately in [its decision note](NEXT_STANDALONE_FEASIBILITY.md). External
dependency lock edits invalidate the key through Turbo's lockfile hash. A
toolchain change is visible only when the project declares it (a global dependency
such as .node-version, or engines); an undeclared toolchain or runtime change keeps
the key and replays output produced by the old one, so RebuildLens reports reuse
and never invents a toolchain cause. The real runtime switch needs a second Node
installation and is recorded with --alt-node; the portable undeclared-toolchain
case asserts the same native behaviour in every normal run, including Linux x64 CI.
Other package managers' lockfiles are not established by this corpus; nothing is
substituted with hand-edited summaries.

## Negative/property checks and residual gates

Rust tests cover missing/invalid hashes and input maps, unknown/cancelled execution,
HIT precedence, non-self persistent graph edges, changing graphs/cycles, ordering,
redacted command/environment/definition values and invalid timestamps. Proptest
varies arbitrary fingerprints and omitted fields; examples alone are insufficient
for those invariants. Proptest is test-only and already used by sibling Lens repos;
manual cases alone miss combinations, while a new general test framework is not
needed. Cargo.lock pins the tested dependency graph.

MacOS arm64 local results and check commands are recorded in the PR/plan; CI runs the
same non-mutating corpus on Linux x64 through pnpm check. Recorded native output
replaces the fixture directory, the resolved npm path and the home directory, and
recording fails if a home path would remain. The raw native task list—not the analyzer's own report—grounds
each claimed fixture outcome. Reports do not preserve raw commands/environment
values; synthetic fixture output contains no project/customer secrets.
