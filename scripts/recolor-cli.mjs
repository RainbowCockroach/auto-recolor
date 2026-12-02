#!/usr/bin/env node
// Runs the Auto Recolor CLI (scripts/recolor.ts) from any folder: bundles it with rolldown,
// then runs it. Plain JS so Node can start it without a TypeScript step.
//
//   node scripts/recolor-cli.mjs help
//
// Needs `npm install` in this repo once. Paths you pass are read from your current folder.
import { rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'rolldown';

const repo = fileURLToPath(new URL('..', import.meta.url));
// One file per run, so agents running several commands at once never read a half-written bundle.
const bundle = `${repo}node_modules/.cache/recolor-cli-${process.pid}.mjs`;

await build({
  input: `${repo}scripts/recolor.ts`,
  platform: 'node',
  logLevel: 'silent',
  output: { file: bundle, format: 'esm' },
});
const { run, UsageError } = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

try {
  const result = await run(process.argv.slice(2));
  if ('help' in result) console.log(result.help);
  else console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
  process.exitCode = e instanceof UsageError ? 2 : 1;
}
