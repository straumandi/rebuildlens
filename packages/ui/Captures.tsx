import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { readJson } from '../contracts/response.mjs';
import {
  apiErrorMessage,
  parseCaptureList,
  parseReport,
  type CaptureEntry,
  type Recording,
  type Report,
} from '../contracts';
import { defaultPair } from './capture-pair';
import { Heading, plural } from './shared';
import { Tag } from './workbench';

const gapNames: Record<string, string> = {
  execution: 'execution',
  cacheStatus: 'cache status',
  taskHashes: 'task hashes',
  inputFingerprints: 'file input fingerprints',
  dependencyFingerprints: 'external dependency fingerprints',
  taskGraph: 'task graph',
  taskDefinitions: 'task definitions',
  globalInputs: 'global cache inputs',
};
const statusNames: Record<Recording['status'], string> = {
  completed: 'completed',
  'build-failed': 'failed',
  cancelled: 'cancelled',
  'timed-out': 'timed out',
  'stop-failed': 'could not be stopped',
};
const when = (ms: number) => new Date(ms).toLocaleString();

/** What one capture is, and what to do about it, in a sentence each. */
export function describeCapture(entry: CaptureEntry): {
  label: string;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
  detail: string;
  next: string;
} {
  const s = entry.state;
  if (s.state === 'invalid') {
    const unsupported = /unsupported/i.test(s.error);
    return {
      label: unsupported ? 'Unsupported' : 'Incomplete',
      tone: 'bad',
      detail: s.error,
      next: unsupported
        ? 'Open it with the RebuildLens version that wrote it, or record it again.'
        : 'Record this build again; an interrupted capture is never compared.',
    };
  }
  const run = s.recording
    ? `Recorded ${when(s.recording.startedAtMs)} · ${s.recording.program} (${plural(s.recording.argumentCount, 'argument', 'arguments')})${s.recording.revision ? ` · ${s.recording.revision.slice(0, 10)}${s.recording.dirty ? ' (uncommitted changes)' : ''}` : ''}`
    : 'Imported Turbo summary';
  if (s.state === 'empty') {
    return {
      label: s.recording ? `No summary · build ${statusNames[s.recording.status]}` : 'No summary',
      tone: 'bad',
      detail: `${s.recording ? run : 'No recording metadata'}. ${s.reason}`,
      next: 'Record the build again; there is no task evidence to compare.',
    };
  }
  const c = s.capture;
  const detail = `${run} · Turbo ${c.toolVersion} · ${plural(c.taskCount, 'task', 'tasks')}`;
  const gaps = Object.entries(c.completeness)
    .filter(([, value]) => value !== 'complete')
    .map(([key, value]) => `${gapNames[key] ?? key} ${value}`);
  if (s.recording && s.recording.status !== 'completed')
    return {
      label: `Partial · build ${statusNames[s.recording.status]}`,
      tone: 'warn',
      detail,
      next: 'Comparable, but it covers only what Turbo recorded before the build ended.',
    };
  if (gaps.length)
    return {
      label: 'Partial evidence',
      tone: 'warn',
      detail,
      next: `${gaps.join(', ')}. Findings that need it stay unknown.`,
    };
  return { label: 'Complete', tone: 'good', detail, next: '' };
}

/** Copied commands must survive folders with spaces; plain paths stay unquoted and readable. */
const shellQuote = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * Lists the session's capture folder and compares two chosen bundles. The previous completed
 * comparison stays on screen, labelled, until the new one succeeds.
 */
export function Captures({
  token,
  headingLevel,
  hasResult,
  onCompared,
  onPending,
}: {
  token: string;
  headingLevel: number;
  hasResult: boolean;
  onCompared: (report: Report, label: string) => void;
  onPending: (pending: string) => void;
}) {
  const auth = { Authorization: `Bearer ${token}` };
  const list = useQuery({
    queryKey: ['captures', token],
    queryFn: async () => {
      const r = await fetch('/api/captures', { headers: auth });
      const body = await readJson(r);
      if (!r.ok) throw new Error(apiErrorMessage(body) ?? 'The capture folder could not be read.');
      return parseCaptureList(body);
    },
  });
  const ready = useMemo(
    () => (list.data?.entries ?? []).filter((e) => e.state.state === 'ready'),
    [list.data],
  );
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const [older, newer] = defaultPair(ready);
    if (!before && older) setBefore(older);
    if (!after && newer) setAfter(newer);
  }, [ready, before, after]);
  if (list.isPending)
    return (
      <p role="status" className="notice">
        Reading the capture folder…
      </p>
    );
  if (!list.data?.folder && !list.error) return null;
  const pick = (id: string) => ready.find((e) => e.id === id);
  const versions = [pick(before), pick(after)].map((e) =>
    e?.state.state === 'ready' ? e.state.capture.toolVersion : '',
  );
  const blocker =
    ready.length < 2
      ? 'This folder needs two comparable captures. Record or capture another build.'
      : !pick(before) || !pick(after)
        ? 'A selected capture is no longer available. Choose two captures from the refreshed list.'
        : before === after
          ? 'Choose two different captures.'
          : versions[0] && versions[1] && versions[0] !== versions[1]
            ? `These captures used different Turbo versions (${versions[0]} and ${versions[1]}). Choose captures recorded with the same version.`
            : '';
  const compare = async () => {
    const label = `${before} → ${after}`;
    setBusy(true);
    setError('');
    onPending(label);
    try {
      const r = await fetch('/api/captures/compare', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ before, after }),
      });
      const body = await readJson(r);
      if (!r.ok) throw new Error(apiErrorMessage(body) ?? 'These captures could not be compared.');
      onCompared(parseReport(body, 'The comparison'), label);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      onPending('');
    }
  };
  const options = (label: string, value: string, set: (id: string) => void) => (
    <label className="capture-select">
      <span>{label}</span>
      <select value={value} onChange={(e) => set(e.target.value)} disabled={busy}>
        {!pick(value) && (
          <option value={value} disabled>
            {value ? `${value} · no longer available` : 'Choose a capture'}
          </option>
        )}
        {ready.map((e) => (
          <option key={e.id} value={e.id}>
            {e.id} · {describeCapture(e).label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="capture-picker" aria-labelledby="capture-picker-heading">
      {list.error && (
        <p role="alert" className="notice error-text">
          {list.error.message}
        </p>
      )}
      <div className="capture-selects">
        <div className="capture-title">
          <Heading level={headingLevel}>
            <span id="capture-picker-heading">Choose two builds</span>
          </Heading>
          {list.data?.folder && (
            <span>
              from <code>{list.data.folder}</code>
            </span>
          )}
        </div>
        {ready.length > 0 && (
          <>
            {options('Before', before, setBefore)}
            <ArrowRight size={18} aria-hidden="true" />
            {options('After', after, setAfter)}
            <button
              className="button primary"
              disabled={busy || !!blocker}
              aria-describedby={blocker ? 'capture-blocker' : undefined}
              onClick={() => void compare()}
            >
              {busy ? 'Comparing…' : 'Compare'}
            </button>
          </>
        )}
        <button className="button subtle" onClick={() => void list.refetch()} disabled={busy}>
          <RefreshCw size={15} /> Refresh list
        </button>
      </div>
      {blocker && (
        <p id="capture-blocker" className="capture-hint">
          {blocker}
        </p>
      )}
      {ready.length < 2 && (
        <div className="capture-hint">
          Record a build into this folder, change something, and record again:
          <code className="command-line">
            rebuildlens record --output{' '}
            {shellQuote(
              `${list.data?.folder ?? 'captures'}/${ready.length === 1 ? 'after' : 'before'}.capture`,
            )}{' '}
            --trust -- pnpm turbo run build
          </code>
          Then select <strong>Refresh list</strong>.
        </div>
      )}
      {error && (
        <p role="alert" className="notice error-text">
          {/[.!?]$/.test(error) ? error : `${error}.`}
          {hasResult && ' The previous comparison is unchanged.'}
        </p>
      )}
      <details className="capture-details" open={ready.length < 2}>
        <summary>
          {plural(list.data?.entries.length ?? 0, 'capture', 'captures')} in this folder
          {list.data?.limited ? ' (first 200 shown)' : ''}
        </summary>
        <ul className="capture-list">
          {(list.data?.entries ?? []).map((entry) => {
            const d = describeCapture(entry);
            return (
              <li key={entry.id}>
                <div>
                  <code>{entry.id}</code>
                  <Tag tone={d.tone}>{d.label}</Tag>
                </div>
                <p>{d.detail}</p>
                {d.next && <p className="capture-next">Next: {d.next}</p>}
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
