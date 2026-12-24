import type { CaptureEntry } from '../contracts';

/**
 * The pair to offer first: the two newest recorded builds, older one first. Imported summaries have
 * no recorded time, so without two recorded builds the folder order decides.
 */
export function defaultPair(ready: CaptureEntry[]): [string, string] {
  const startedAt = (e: CaptureEntry) =>
    e.state.state === 'ready' ? e.state.recording?.startedAtMs : undefined;
  const recorded = ready
    .filter((e) => startedAt(e) !== undefined)
    .sort((a, b) => startedAt(a)! - startedAt(b)!);
  const [before, after] = recorded.length > 1 ? recorded.slice(-2) : ready;
  return [before?.id ?? '', after?.id ?? ''];
}
