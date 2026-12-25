import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { version } from '../../../package.json';
import { Brand, Theme } from '../../../packages/ui/shared';
import recordedSample from '../../../packages/contracts/demo.json';
import { parseReport } from '../../../packages/contracts';
import { AgentSetup, Answers, Code, InstallCode, InstallNotes, SiteFooter } from './kit';

const repository = 'https://github.com/straumandi/rebuildlens';
const sample = parseReport(recordedSample, 'The bundled example');
type Task = (typeof sample.tasks)[number];

/** Tasks in dependency order, each below the task it depends on and `up` rows away from it. */
function chain(tasks: readonly Task[]) {
  const below = (parent: Task | null, depth: number): { task: Task; depth: number }[] =>
    tasks
      .filter((t) => (parent ? t.dependencies[0] === parent.id : t.dependencies.length === 0))
      .flatMap((task) => [{ task, depth }, ...below(task, depth + 1)]);
  const rows = below(null, 0);
  return rows.map((row, i) => ({
    ...row,
    up: i - rows.findIndex((r) => r.task.id === row.task.dependencies[0]),
  }));
}

function Outcome({ status, run }: { status: Task['afterStatus']; run: string }) {
  const cached = status === 'HIT';
  return (
    <span className={'ledger-outcome ' + (cached ? 'is-cached' : 'is-run')}>
      <span className="sr-only">{run}: </span>
      {cached ? 'cached' : 'ran'}
    </span>
  );
}

function Reason({ task }: { task: Task }) {
  const file = task.changes.find((c) => c.kind === 'file');
  if (file)
    return (
      <>
        <code>{file.field}</code> changed
      </>
    );
  if (task.changedDependencies[0])
    return (
      <>
        <code>{task.changedDependencies[0]}</code> changed before it
      </>
    );
  return <>Same cache key as before</>;
}

function Ledger() {
  return (
    <figure className="ledger">
      <div className="ledger-head" aria-hidden="true">
        <span>Task</span>
        <span>First run</span>
        <span>Second run</span>
        <span>What RebuildLens found</span>
      </div>
      <ul>
        {chain(sample.tasks).map(({ task, depth, up }) => (
          <li
            key={task.id}
            className={task.beforeHash === task.afterHash ? undefined : 'is-changed'}
            style={{ '--depth': depth, '--up': up } as React.CSSProperties}
          >
            <code className="ledger-task">{task.id}</code>
            <Outcome status={task.beforeStatus} run="First run" />
            <Outcome status={task.afterStatus} run="Second run" />
            <span className="ledger-reason">
              <Reason task={task} />
            </span>
          </li>
        ))}
      </ul>
      <figcaption>
        Two real runs, recorded with Turborepo {sample.after.version}. Between them, one file in the
        shared package was edited.
      </figcaption>
    </figure>
  );
}

const asked = sample.tasks.find((t) => t.id === '@fixture/web#build')!;
const answer = JSON.stringify(
  {
    id: asked.id,
    afterStatus: asked.afterStatus,
    rule: asked.rule,
    title: asked.title,
    changedDependencies: asked.changedDependencies,
    nextStep: asked.nextStep,
  },
  null,
  2,
);

export function Landing({ children }: { children: ReactNode }) {
  return (
    <div className="site" id="top">
      <a className="skip" href="#explorer">
        Skip to explorer
      </a>
      <nav className="s-wrap s-nav" aria-label="Main navigation">
        <Brand />
        <a className="s-optional" href="#explorer">
          Try it
        </a>
        <a href="#install">Install</a>
        <a className="s-optional" href="#agents">
          AI agents
        </a>
        <a href={repository}>GitHub</a>
        <Theme />
      </nav>
      <main>
        <section className="s-wrap s-hero">
          <div className="s-hero-text">
            <h1>
              Your build ran again. <span>Find out why.</span>
            </h1>
            <div>
              <p className="s-lead">
                RebuildLens compares two Turborepo runs. For each task that missed the cache, it
                shows what changed: a file, an environment variable or a task it depends on.
              </p>
              <div className="s-actions">
                <a className="button primary" href="#install">
                  Install RebuildLens
                </a>
                <a className="button" href="#explorer">
                  Try it in the browser <ArrowRight size={17} />
                </a>
              </div>
              <p className="s-terms">
                Free and open source. Runs on your computer, without an account.
              </p>
            </div>
          </div>
          <Ledger />
        </section>

        <section id="explorer" className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Try it on that build</h2>
              <p>
                This is the real inspector with the two runs from above. Pick a task to see its
                evidence. This website has no access to your repository.
              </p>
            </div>
            <div className="s-bleed">{children}</div>
          </div>
        </section>

        <section id="install" className="s-section">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Compare your own builds</h2>
            </div>
            <div className="s-split">
              <h3>1. Install it</h3>
              <InstallCode product="rebuildlens" version={version} />
              <InstallNotes product="rebuildlens">
                <p>
                  npm needs Node 22 or newer. The downloads for macOS and Linux need nothing else.
                </p>
              </InstallNotes>
            </div>
            <div className="s-split">
              <h3>2. Run your build twice, then compare</h3>
              <Code
                name="Comparison commands"
                snippets={[
                  {
                    label: 'In your Turborepo project',
                    code: [
                      'pnpm turbo run build --summarize',
                      '# change something, then build again',
                      'pnpm turbo run build --summarize',
                      '',
                      'rebuildlens compare --open',
                    ].join('\n'),
                  },
                ]}
              />
              <div className="s-notes">
                <p>
                  With <code>--summarize</code>, Turborepo saves a record of each run.{' '}
                  <code>compare</code> reads the two newest records and starts no build.
                </p>
                <p>
                  In CI, <code>--fail-on regression</code> fails the job when a task lost its cached
                  result.{' '}
                  <a className="s-link" href={`${repository}/blob/main/README.md`}>
                    All commands
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="agents" className="s-section s-tint">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Let your coding agent ask</h2>
              <p>
                RebuildLens is also an MCP server. Your agent can look up why a task ran again
                instead of guessing from the build log.
              </p>
            </div>
            <div className="s-split s-ask">
              <div className="s-exchange">
                <blockquote>“Why did the web build run again?”</blockquote>
                <Code
                  name="Example answer"
                  snippets={[{ label: 'What the agent gets back (excerpt)', code: answer }]}
                />
              </div>
              <div className="s-notes">
                <AgentSetup product="rebuildlens" />
                <p>
                  Run this in your repository. The agent can list and compare your recorded builds.
                  It can’t start a build or read files outside the project.{' '}
                  <a className="s-link" href={`${repository}/blob/main/docs/MCP.md`}>
                    MCP guide
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="s-section">
          <div className="s-wrap">
            <div className="s-heading">
              <h2>Good to know before you start</h2>
            </div>
            <Answers
              items={[
                [
                  'Which projects does it work with?',
                  'Projects that build with Turborepo 2.x, for example Next.js, React and Node.js. It is tested with 2.9.18, 2.10.13, 2.11.10 and 2.11.17; reports from other 2.x versions say that they are unverified. Standalone Next.js has coarse build evidence only, so there is no standalone adapter. Nx and Gradle are not supported.',
                ],
                [
                  'Does every rerun mean wasted work?',
                  'No. When an input changed, the task usually has to run. RebuildLens shows you which input it was, so you can decide whether the task should depend on it.',
                ],
                [
                  'What can it not see?',
                  'Caches inside Next.js or a compiler, caches that your CI restores, and whether a remote cache was available. If the cache key is the same and the task still ran, the report says so and leaves the cause open.',
                ],
                [
                  'What leaves my computer?',
                  'Nothing, unless you share a report. Reports leave out commands, source code and the values of environment variables. They do contain task names, file paths and hashes, so read a report before you share it. A coding agent sends the answers it reads to its model provider.',
                ],
              ]}
            />
          </div>
        </section>
      </main>
      <SiteFooter product="rebuildlens" brand={<Brand />} />
    </div>
  );
}
