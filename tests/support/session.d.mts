export function session(args?: string[]): Promise<{ url: string; close: () => Promise<unknown> }>;
