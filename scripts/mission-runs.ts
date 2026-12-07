import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { RUN_EXPORT_PATH, type RunStore } from '../src/server/run-archive.ts';

type RunPage = NonNullable<ReturnType<RunStore['read']>>;
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { url: { type: 'string' }, mission: { type: 'string' }, since: { type: 'string' }, before: { type: 'string' },
    output: { type: 'string', short: 'o' }, input: { type: 'string' } },
});
const [command, id] = positionals;
if (!['list', 'export', 'report'].includes(command) || command !== 'list' && !id && !values.input) {
  throw new Error('Usage: npm run mission-runs -- list|export|report [run-id] [--url URL] [--output FILE] [--input FILE]');
}

const token = process.env.FLIGHT_RUN_EXPORT_TOKEN;
const origin = new URL(values.url ?? 'https://flight-api.ryanbeatty.net');
if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))) {
  throw new Error('Use HTTPS or a local loopback address.');
}

async function request<T>(path: string, params: URLSearchParams) {
  if (!token) throw new Error('Set FLIGHT_RUN_EXPORT_TOKEN in your shell.');
  const url = new URL(path, origin);
  url.search = params.toString();
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' });
  if (!response.ok) throw new Error(`Mission run request failed with HTTP ${response.status}.`);
  return await response.json() as T;
}

async function download(id: string) {
  const path = RUN_EXPORT_PATH + '/' + encodeURIComponent(id);
  const run = await request<RunPage>(path, new URLSearchParams());
  while (run.next !== undefined) {
    const next = await request<RunPage>(path, new URLSearchParams({ from: String(run.next) }));
    run.batches.push(...next.batches);
    run.next = next.next;
    run.throughMs = next.throughMs;
    run.summary = next.summary;
    run.status = next.status;
  }
  return run;
}

if (command === 'list') {
  const params = new URLSearchParams();
  for (const name of ['mission', 'since', 'before'] as const) {
    if (values[name]) params.set(name, values[name]);
  }
  const runs = await request<RunPage[]>(RUN_EXPORT_PATH, params);
  for (const run of runs) {
    console.log([run.header.id, new Date(run.header.startedAt).toISOString(), run.header.mission,
      run.summary?.outcome ?? run.status].join('\t'));
  }
} else {
  const run = values.input ? JSON.parse(await readFile(values.input, 'utf8')) as RunPage : await download(id);
  const json = JSON.stringify(run);
  if (command === 'report') {
    const template = await readFile(new URL('./mission-run-report.html', import.meta.url), 'utf8');
    const safe = json.replaceAll('<', '\\u003c');
    const path = values.output ?? `mission-run-${run.header.id}.html`;
    await writeFile(path, template.replace('<!-- Run data -->', () => safe), { flag: 'wx' });
    console.log(path);
  } else if (values.output) {
    await writeFile(values.output, json + '\n', { flag: 'wx' });
  } else console.log(json);
}
