export interface Difference {
  field: string;
  before: string | null;
  after: string | null;
  kind: string;
}
export interface Task {
  id: string;
  package: string;
  name: string;
  beforeStatus: string;
  afterStatus: string;
  beforeHash: string | null;
  afterHash: string | null;
  durationMs: number | null;
  changes: Difference[];
  dependencies: string[];
  changedDependencies: string[];
  rule: string;
  title: string;
  explanation: string;
  nextStep: string;
  evidence: string;
}
export interface Run {
  id: string;
  tool: string;
  version: string;
  durationMs: number | null;
}
export interface Report {
  schemaVersion: number;
  product: string;
  source: string;
  before: Run;
  after: Run;
  tasks: Task[];
  warnings: string[];
}
