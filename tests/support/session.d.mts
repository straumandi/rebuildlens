/** The program under test: the packaged one with REBUILDLENS_BINARY, else the debug build. */
export const binary: string;
export function session(args?: string[]): Promise<{ url: string; close: () => Promise<unknown> }>;
