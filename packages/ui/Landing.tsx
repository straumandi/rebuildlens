import type { ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  FileCode2,
  GitBranch,
  LockKeyhole,
  ScanLine,
  Terminal,
  Braces,
} from 'lucide-react';
import { Brand, Theme, Copy } from './shared';
import { CreatorCredit } from './CreatorCredit';
import recordedSample from '../contracts/demo.json';
import { parseReport } from '../contracts';

const repository = 'https://github.com/straumandi/rebuildlens';
const sample = parseReport(recordedSample, 'The bundled example');
const firstChange = sample.tasks[0].changes[0];
const setup = 'pnpm install --frozen-lockfile\npnpm build:web\ncargo run -- demo';

function EvidencePreview() {
  return (
    <div
      className="hero-art"
      aria-label="Recorded fixture: a changed source fingerprint and its upstream task connection"
    >
      <div className="trace-chrome">
        <span className="window-dots">
          <i />
          <i />
          <i />
        </span>
        <span>rebuildlens / investigation</span>
        <ScanLine size={15} />
      </div>
      <div className="trace-body">
        <div className="trace-title">
          <span className="trace-number">01</span>
          <div>
            <small>START WITH THE QUESTION</small>
            <h2>Why did this task run?</h2>
          </div>
        </div>
        <div className="trace-task">
          <span className="trace-task-icon">
            <Braces size={20} />
          </span>
          <div>
            <code>@fixture/shared#build</code>
            <small>Recorded Turbo task</small>
          </div>
          <span className="trace-status">Executed</span>
        </div>
        <div className="trace-link">
          <span />
          <small>follow the evidence</small>
        </div>
        <div className="trace-file">
          <div>
            <FileCode2 size={16} />
            <code>{firstChange.field}</code>
            <span>changed</span>
          </div>
          <div className="trace-hashes">
            <code>{firstChange.before?.slice(0, 12) ?? 'unavailable'}</code>
            <ArrowRight size={16} />
            <code>{firstChange.after?.slice(0, 12) ?? 'unavailable'}</code>
          </div>
        </div>
        <div className="trace-verdict">
          <span>
            <Check size={17} />
          </span>
          <div>
            <strong>A declared file input changed.</strong>
            <p>The fingerprint is different. The source text stays local.</p>
          </div>
        </div>
        <div className="trace-downstream">
          <GitBranch size={15} />
          <span>
            Upstream link to <code>@fixture/web#build</code>
          </span>
          <ArrowUpRight size={14} />
        </div>
      </div>
      <div className="trace-footer">
        <span className="status-dot" />
        Recorded evidence, no guesswork<span>Turbo {sample.after.version}</span>
      </div>
      <div className="art-caption">
        <span>ACTUAL FIXTURE</span> A small change. An inspectable explanation.
      </div>
    </div>
  );
}

export function Landing({ children }: { children: ReactNode }) {
  return (
    <div className="site" id="top">
      <a className="skip" href="#explorer">
        Skip to explorer
      </a>
      <nav className="site-nav" aria-label="Main navigation">
        <Brand />
        <div>
          <a href="#workflow">How it works</a>
          <a href="#setup">Get started</a>
          <a href={repository} className="github-link">
            GitHub <ArrowUpRight size={14} />
          </a>
          <Theme />
        </div>
      </nav>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow hero-eyebrow">
              <span className="status-dot" /> THE BUILD CACHE, EXPLAINED.
            </div>
            <h1>
              Your build <br />
              ran again.
              <br />
              <em>Find out why.</em>
            </h1>
            <p>
              Two builds. One clear explanation. Trace changed inputs and upstream tasks back to the
              evidence that matters.
            </p>
            <div className="hero-actions">
              <a className="button primary" href="#explorer">
                Explore the comparison <ArrowRight size={17} />
              </a>
              <a className="button" href="#setup">
                <Terminal size={17} /> Run locally
              </a>
            </div>
            <div className="hero-note">
              <span>
                <LockKeyhole size={14} /> Local by design
              </span>
              <span>
                <Braces size={14} /> Rust + React
              </span>
              <span>No account needed</span>
            </div>
          </div>
          <EvidencePreview />
        </section>
        <div className="scope-strip">
          <span>MADE FOR YOUR TURBO WORKFLOW</span>
          <strong>
            Turborepo <span>/</span> React <span>/</span> Next.js <span>/</span> Node.js
          </strong>
          <small>Task-cache evidence. Framework internals stay outside the scope.</small>
        </div>
        <section id="workflow" className="workflow">
          <div className="workflow-intro">
            <span className="eyebrow">FROM “WHY?” TO “THERE IT IS.”</span>
            <h2>
              Less log archaeology.
              <br />
              More actual answers.
            </h2>
            <p>Keep the question, finding, and supporting evidence in the same place.</p>
          </div>
          <div className="workflow-steps">
            {[
              {
                icon: Terminal,
                n: '01',
                title: 'Bring two real builds',
                body: 'Use actual Turbo run summaries. Compare what happened without running your build commands again.',
              },
              {
                icon: ScanLine,
                n: '02',
                title: 'Follow the difference',
                body: 'Start with an explanation. Inspect changed fingerprints, task keys, and linked upstream tasks.',
              },
              {
                icon: ArrowUpRight,
                n: '03',
                title: 'Share what you learned',
                body: 'Export normalized JSON or a portable HTML report. Keep the evidence attached to the conclusion.',
              },
            ].map(({ icon: Icon, n, title, body }) => (
              <article key={n}>
                <div className="step-top">
                  <Icon size={21} />
                  <span>{n}</span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="explorer" className="explorer-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">TAKE A CLOSER LOOK</span>
              <h2>A build story you can follow.</h2>
            </div>
            <p>
              Explore a recorded real Turbo fixture.
              <br />
              This website has no access to your repository.
            </p>
          </div>
          {children}
          <p className="explorer-note">
            <LockKeyhole size={14} /> Recorded real Turbo builds · Evidence only · No build commands
            executed
          </p>
        </section>
        <section id="setup" className="setup">
          <div>
            <span className="eyebrow">YOUR MACHINE. YOUR EVIDENCE.</span>
            <h2>
              Small footprint.
              <br />
              <em>Closer to the source.</em>
            </h2>
            <p>
              A Rust core and a local browser inspector. No hosted backend, telemetry, or database
              to configure.
            </p>
            <p className="setup-requirements">
              Archives for macOS (Apple Silicon) and Linux x64 need no Node, Rust, pnpm or Turbo to
              compare summaries. Building from source requires Rust 1.99.1, Node 22.16+ and pnpm
              11.25.0.
            </p>
            <a className="text-link" href={`${repository}/releases/latest`}>
              Download the latest release <ArrowUpRight size={16} />
            </a>{' '}
            <a className="text-link" href={`${repository}/blob/main/README.md`}>
              Read the setup guide <ArrowUpRight size={16} />
            </a>
          </div>
          <div className="terminal">
            <div className="terminal-header">
              <span>
                <Terminal size={15} /> source checkout
              </span>
              <Copy value={setup} label="Copy commands" />
            </div>
            <pre role="region" aria-label="Setup commands" tabIndex={0}>
              <code>
                <span className="terminal-comment"># Start with the recorded demo</span>
                {'\n'}
                <span>$ </span>pnpm install --frozen-lockfile{'\n'}
                <span>$ </span>pnpm build:web{'\n'}
                <span>$ </span>cargo run -- demo
              </code>
            </pre>
            <p>
              <span className="status-dot" /> Your evidence stays on 127.0.0.1
            </p>
          </div>
        </section>
        <section className="faq">
          <div>
            <span className="eyebrow">BEFORE YOU DIVE IN</span>
            <h2>
              Clear about
              <br />
              the boundaries.
            </h2>
          </div>
          <div>
            {[
              [
                'Can I run it in CI?',
                'Yes. compare --json prints a versioned report, a normal cache miss exits 0, and --fail-on regression is an explicit opt-in to fail on lost cache reuse. The repository documents a GitHub Actions example that uploads the redacted report without a hosted service or write token.',
              ],
              [
                'Does it support my Next.js or React project?',
                'The initial adapter compares Turbo task-cache evidence. React, Next.js, and Node projects using Turbo can participate. Standalone Next.js has coarse build evidence only: no compiler cache hit/miss causes and no standalone adapter. Its feasibility report awaits owner review. Runtime caches, Nx, and Gradle remain future work.',
              ],
              [
                'Does every miss mean wasted work?',
                'No. Changed inputs often require a rebuild. A matching key with a miss does not prove eviction or an unavailable remote cache. The report preserves that uncertainty.',
              ],
              [
                'Does it upload my code?',
                'There is no hosted backend or telemetry. The local analyzer omits commands, environment values, and source text from normalized reports. Review names, paths, and hashes before sharing.',
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="closing">
          <span className="closing-mark">
            <ScanLine size={28} />
          </span>
          <h2>
            The next cache miss
            <br />
            deserves an explanation.
          </h2>
          <a className="button primary" href="#explorer">
            Follow the evidence <ArrowRight size={17} />
          </a>
          <span className="eyebrow">BUILT WITH CURIOSITY. BACKED BY EVIDENCE.</span>
        </section>
      </main>
      <footer>
        <Brand />
        <CreatorCredit />
        <a href={repository}>
          Source on GitHub <ArrowUpRight size={14} />
        </a>
      </footer>
    </div>
  );
}
