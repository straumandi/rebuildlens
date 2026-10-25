import { CreatorCredit } from './CreatorCredit';
import { useState, useEffect } from 'react';
import {
  Search,
  ArrowRight,
  ChevronRight,
  FileCode2,
  GitBranch,
  Layers,
  Clock3,
  CheckCircle2,
  Info,
  FolderOpen,
  ArrowDownRight,
  ScanLine,
} from 'lucide-react';
import recordedSample from '../contracts/demo.json';
import {
  apiErrorMessage,
  parseReport,
  type CacheStatus,
  type Report,
  type Task,
} from '../contracts';
import {
  AppHeader,
  Badge,
  Export,
  Heading,
  Import,
  Copy,
  plural,
  useReport,
  useSearch,
} from './shared';
const TABS = ['inputs', 'dependencies', 'provenance'] as const;
type TabId = (typeof TABS)[number];
// The bundled example is checked like any other boundary input; it renders nothing otherwise.
const sample = parseReport(recordedSample, 'The bundled example');
const duration = (n: number | null | undefined) =>
  n == null ? 'Not captured' : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(2)} s`;
const short = (s: string | null | undefined) => (s ? s.slice(0, 16) : 'unavailable');
const outcomes: Record<CacheStatus, string> = {
  HIT: 'Reused',
  MISS: 'Executed',
  FAILED: 'failed',
  UNAVAILABLE: 'unavailable',
  UNKNOWN: 'unknown',
};
function Outcome({ status }: { status: CacheStatus }) {
  return (
    <Badge tone={status === 'HIT' ? 'good' : status === 'MISS' ? 'warn' : 'neutral'}>
      {outcomes[status]}
    </Badge>
  );
}
export function Inspector({ embedded = false }: { embedded?: boolean }) {
  const { report, token, setReport, error, loading } = useReport<Report>(sample, parseReport);
  const [selected, setSelected] = useState(report.tasks[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [tab, setTab] = useState<TabId>('inputs');
  // Embedded in the site, the page owns h1 and the section h2; the inspector starts at h3.
  const level = (n: number) => (embedded ? n + 2 : n);
  const searchRef = useSearch();
  useEffect(() => {
    setSelected(report.tasks[0]?.id ?? '');
  }, [report]);
  const visible = report.tasks.filter(
    (t) =>
      (filter === 'all' ||
        (filter === 'executed' ? t.afterStatus === 'MISS' : t.changes.length > 0)) &&
      t.id.toLowerCase().includes(search.toLowerCase()),
  );
  const task = report.tasks.find((t) => t.id === selected) ?? report.tasks[0];
  const executed = report.tasks.filter((t) => t.afterStatus === 'MISS').length;
  const reused = report.tasks.filter((t) => t.afterStatus === 'HIT').length;
  const changed = report.tasks.reduce(
    (n, t) => n + t.changes.filter((c) => c.kind === 'file').length,
    0,
  );
  const Workspace = embedded ? 'section' : 'main';
  return (
    <div
      className={'inspector cache-app ' + (embedded ? 'embedded' : '')}
      id={embedded ? 'sample-inspector' : 'top'}
    >
      {!embedded && (
        <a className="skip" href="#workspace">
          Skip to comparison
        </a>
      )}
      <AppHeader label={token ? 'Local evidence session' : 'Recorded real Turbo fixture'}>
        <Import<Report>
          token={embedded ? '' : token}
          onImport={setReport}
          parseResult={parseReport}
          errorMessage={apiErrorMessage}
        />
        <Export report={report} />
      </AppHeader>
      <Workspace id="workspace">
        <div className="workspace-title">
          <div>
            <div className="eyebrow">
              BUILD INVESTIGATION <span>/</span> TURBO TASK CACHE
            </div>
            <Heading level={level(1)}>What changed between builds?</Heading>
            <p>Every rebuild has a story. Follow the evidence.</p>
          </div>
          <Badge tone="accent">Turborepo {report.after.version}</Badge>
        </div>
        {loading && (
          <p role="status" className="notice">
            Loading the local comparison…
          </p>
        )}
        {error && (
          <p role="alert" className="notice error-text">
            {error}
          </p>
        )}
        <div className="run-pair">
          <div>
            <small>
              <span className="run-step">01</span> BEFORE BUILD
            </small>
            <code title={report.before.id}>{report.before.id.slice(0, 18)}</code>
            <span>{duration(report.before.durationMs)} wall time</span>
          </div>
          <ArrowRight size={20} />
          <div>
            <small>
              <span className="run-step">02</span> AFTER BUILD
            </small>
            <code title={report.after.id}>{report.after.id.slice(0, 18)}</code>
            <span>{duration(report.after.durationMs)} wall time</span>
          </div>
          <div className="run-source">
            <span className="status-dot" />
            <span>
              {report.source}
              <small>No build commands are executed here.</small>
            </span>
          </div>
        </div>
        <div className="stat-row">
          <div>
            <Layers size={18} />
            <strong>{report.tasks.length}</strong>
            <span>compared tasks</span>
          </div>
          <div>
            <ArrowDownRight size={18} />
            <strong>{executed}</strong>
            <span>executed after</span>
          </div>
          <div>
            <CheckCircle2 size={18} />
            <strong>{reused}</strong>
            <span>reused after</span>
          </div>
          <div>
            <FileCode2 size={18} />
            <strong>{changed}</strong>
            <span>file fingerprint changes</span>
          </div>
        </div>
        <div className="investigation">
          <aside className="task-sidebar" aria-label="Tasks">
            <div className="sidebar-heading">
              <Heading level={level(2)}>Tasks</Heading>
              <span>{visible.length}</span>
            </div>
            <label className="search">
              <Search size={15} />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a task…"
                aria-label="Search tasks"
              />
              <kbd>⌘ K</kbd>
            </label>
            <div className="filter-row" role="group" aria-label="Task filter">
              {[
                ['all', 'All'],
                ['executed', 'Executed'],
                ['changed', 'Changed inputs'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="task-list">
              {visible.map((t) => (
                <button
                  className={'task-item ' + (task?.id === t.id ? 'selected' : '')}
                  key={t.id}
                  aria-pressed={task?.id === t.id}
                  onClick={() => setSelected(t.id)}
                >
                  <span className="task-item-top">
                    <FolderOpen size={15} />
                    <code title={t.package}>{t.package}</code>
                    <ChevronRight size={15} />
                  </span>
                  <span>
                    <strong>{t.name}</strong>
                    <Outcome status={t.afterStatus} />
                  </span>
                  <small>
                    {t.changes.length
                      ? plural(t.changes.length, 'evidence difference', 'evidence differences')
                      : t.changedDependencies.length
                        ? 'Upstream changes connected'
                        : 'No file differences recorded'}
                  </small>
                </button>
              ))}
              {!visible.length && (
                <div className="empty">
                  <Search size={24} />
                  <Heading level={level(3)}>No matching tasks</Heading>
                  <p>Try a different search or filter.</p>
                  <button
                    className="button"
                    onClick={() => {
                      setSearch('');
                      setFilter('all');
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </div>
            <div className="sidebar-note">
              <Info size={15} />
              <p>A cache miss can be correct. These are execution counts, not wasted time.</p>
            </div>
          </aside>
          {task ? (
            <section className="task-detail" aria-label="Selected task">
              <div className="detail-heading">
                <div>
                  <span className="eyebrow">
                    <ScanLine size={13} /> TASK INVESTIGATION
                  </span>
                  <Heading level={level(2)}>{task.id}</Heading>
                </div>
                <Copy
                  value={`${task.id}\n${task.title}\n${task.explanation}\nNext: ${task.nextStep}`}
                />
              </div>
              <div className="outcome-pair">
                <div>
                  <small>BEFORE</small>
                  <Outcome status={task.beforeStatus} />
                  <code>{short(task.beforeHash)}</code>
                </div>
                <ArrowRight size={18} />
                <div>
                  <small>AFTER</small>
                  <Outcome status={task.afterStatus} />
                  <code>{short(task.afterHash)}</code>
                </div>
                <div className="duration">
                  <Clock3 size={15} />
                  {duration(task.durationMs)}
                  <small>observed task duration</small>
                </div>
              </div>
              <article className={'finding ' + (task.rule === 'reused' ? 'positive' : '')}>
                <div>
                  <Badge tone={task.rule === 'reused' ? 'good' : 'warn'}>
                    {task.rule === 'upstream-link'
                      ? 'Investigation path'
                      : task.rule === 'missing-evidence'
                        ? 'Evidence unavailable'
                        : task.rule === 'reused'
                          ? 'Observed reuse'
                          : 'Observed evidence'}
                  </Badge>
                  <span className="rule">{task.rule}</span>
                </div>
                <Heading level={level(3)}>{task.title}</Heading>
                <p>{task.explanation}</p>
                <details>
                  <summary>What should I inspect next?</summary>
                  <p>{task.nextStep}</p>
                </details>
              </article>
              <div className="evidence-heading">
                <span className="eyebrow">THE EVIDENCE TRAIL</span>
                <Badge>Read only</Badge>
              </div>
              <div className="tabs" role="tablist" aria-label="Task evidence">
                {(
                  [
                    ['inputs', `Differences (${task.changes.length})`],
                    ['dependencies', `Dependencies (${task.dependencies.length})`],
                    ['provenance', 'Evidence & limits'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    id={`tab-${value}`}
                    role="tab"
                    key={value}
                    aria-selected={tab === value}
                    aria-controls="evidence-panel"
                    tabIndex={tab === value ? 0 : -1}
                    onClick={() => setTab(value)}
                    onKeyDown={(e) => {
                      const i = TABS.indexOf(tab);
                      const next =
                        e.key === 'ArrowRight'
                          ? TABS[(i + 1) % TABS.length]
                          : e.key === 'ArrowLeft'
                            ? TABS[(i - 1 + TABS.length) % TABS.length]
                            : e.key === 'Home'
                              ? TABS[0]
                              : e.key === 'End'
                                ? TABS[TABS.length - 1]
                                : null;
                      if (!next) return;
                      e.preventDefault();
                      setTab(next);
                      document.getElementById('tab-' + next)?.focus();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div
                id="evidence-panel"
                className="evidence-panel"
                role="tabpanel"
                aria-labelledby={`tab-${tab}`}
                tabIndex={0}
              >
                {tab === 'inputs' ? (
                  <Differences task={task} headingLevel={level(3)} />
                ) : tab === 'dependencies' ? (
                  <>
                    <div className="panel-intro">
                      <GitBranch size={17} />
                      <p>
                        Native dependency edges. A connection is not proof of changed output
                        content.
                      </p>
                    </div>
                    {task.dependencies.length ? (
                      task.dependencies.map((id) => (
                        <button
                          className="dependency-link"
                          key={id}
                          disabled={!report.tasks.some((t) => t.id === id)}
                          onClick={() => {
                            setSelected(id);
                            setTab('inputs');
                          }}
                        >
                          <GitBranch size={16} />
                          <code>{id}</code>
                          <Badge tone={task.changedDependencies.includes(id) ? 'warn' : 'neutral'}>
                            {task.changedDependencies.includes(id)
                              ? 'Hash changed'
                              : 'No changed hash recorded'}
                          </Badge>
                          <ArrowRight size={16} />
                        </button>
                      ))
                    ) : (
                      <div className="empty small">
                        <GitBranch size={24} />
                        <Heading level={level(3)}>No upstream tasks recorded</Heading>
                        <p>This summary lists no task dependency edges for this task.</p>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <Heading level={level(3)}>Where this finding comes from</Heading>
                    <p>{task.evidence}</p>
                    <div className="provenance">
                      <span>Adapter</span>
                      <strong>Turbo 2.x · schema 1</strong>
                      <span>Captured layer</span>
                      <strong>Task output cache</strong>
                      <span>Not observed</span>
                      <strong>File text, inner Next.js cache, remote cache storage</strong>
                    </div>
                    {report.warnings.map((w) => (
                      <p className="limit" key={w}>
                        <Info size={16} />
                        {w}
                      </p>
                    ))}
                  </>
                )}
              </div>
            </section>
          ) : (
            <div className="empty">
              <Heading level={level(2)}>No tasks in this report</Heading>
            </div>
          )}
        </div>
        <div className="app-footer">
          <span>
            <span className="status-dot" />
            Local analysis · no telemetry
          </span>
          <span>Fingerprints are evidence. They are not file content.</span>
          {!embedded && <CreatorCredit />}
        </div>
      </Workspace>
    </div>
  );
}
function Differences({ task, headingLevel }: { task: Task; headingLevel: number }) {
  return (
    <>
      {task.changes.length ? (
        <>
          <div className="panel-intro">
            <FileCode2 size={17} />
            <p>Recorded fingerprint and metadata differences. No source contents are captured.</p>
          </div>
          <div className="diff-list">
            {task.changes.map((d, i) => (
              <article className="diff-item" key={d.kind + d.field + i}>
                <div>
                  <FileCode2 size={16} />
                  <code>{d.field}</code>
                  <Badge>{d.kind}</Badge>
                </div>
                <div className="diff-values">
                  <span>
                    <small>BEFORE</small>
                    <code>{d.before ?? 'Unavailable / not present'}</code>
                  </span>
                  <ArrowRight size={16} />
                  <span>
                    <small>AFTER</small>
                    <code>{d.after ?? 'Unavailable / not present'}</code>
                  </span>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <div className="empty small">
          <CheckCircle2 size={26} />
          <Heading level={headingLevel}>No supported input differences recorded</Heading>
          <p>
            A task hash may depend on evidence not fully exposed by this adapter. Inspect the
            explanation and dependency links.
          </p>
        </div>
      )}
    </>
  );
}
