import { appendFileSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// Loaded only by the disposable copy. The test controller publishes a new module
// between launches, outside Vite's watched tree, so no hot reload can interrupt XR.
export function questProbe(): Plugin {
  return {
    name: 'quest-probe',
    configureServer(server) {
      const directory = process.env.FLIGHT_PROBE_DIR!;
      server.middlewares.use('/__probe', async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        try {
          const job = JSON.parse(readFileSync(directory + '/job.json', 'utf8'));
          // Vite may append ?import to a dynamic module request.
          if (req.method === 'GET' && req.url?.split('?')[0] === '/' + job.build + '.js') {
            res.setHeader('Content-Type', 'text/javascript');
            res.end('export default ' + JSON.stringify(job));
            return;
          }
          if (req.method === 'POST' && req.url === '/' + job.build && req.headers['content-type'] === 'application/json'
              && Number(req.headers['content-length']) <= 32768) {
            let text = '';
            for await (const chunk of req) text += chunk;
            const beat = JSON.parse(text);
            if (beat.build === job.build) {
              appendFileSync(directory + '/beats.jsonl', JSON.stringify(beat) + '\n');
              res.end('ok');
              return;
            }
          }
        } catch { /* The controller has ended this trial. */ }
        res.writeHead(409).end();
      });
    },
  };
}
