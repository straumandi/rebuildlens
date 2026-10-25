// A stand-in build for recording tests. Writes a real recorded Turbo summary fixture into
// .turbo/runs when TURBO_RUN_SUMMARY is set, like Turbo does, then behaves per `mode`.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [mode, fixture = 'before'] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '../..');
const summary = () => {
  if (process.env.TURBO_RUN_SUMMARY !== 'true') return;
  fs.mkdirSync('.turbo/runs', { recursive: true });
  fs.copyFileSync(
    path.join(root, `fixtures/turbo/${fixture}.json`),
    `.turbo/runs/${Date.now()}-${process.pid}.json`,
  );
};
const forever = () => setInterval(() => {}, 1000);
console.log(`fake build ${mode} started`);
console.error('fake build diagnostic');
if (mode === 'ok') summary();
if (mode === 'fail') {
  summary();
  process.exit(3);
}
if (mode === 'flood') {
  process.stdout.write('x'.repeat(3 * 1024 * 1024) + '\n');
  summary();
}
if (mode === 'hang' || mode === 'stubborn') {
  // A grandchild in the same process group that ignores interrupts.
  const child = spawn(
    process.execPath,
    ['-e', "process.on('SIGINT',()=>{});setInterval(()=>{},1000)"],
    {
      stdio: 'ignore',
    },
  );
  fs.writeFileSync('grandchild.pid', String(child.pid));
  if (mode === 'stubborn') process.on('SIGINT', () => {});
  else process.on('SIGINT', () => process.exit(130));
  console.log('ready');
  forever();
}
