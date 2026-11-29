import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import { attachFlightServer } from './src/server/socket.ts';
import { HeadsetDiagnostics } from './src/server/headset-diagnostics.ts';
import { publicSocketUrl } from './src/shared/socket-url.ts';
import { openLocalProfiles } from './src/server/local-profiles.ts';

export default defineConfig(({ mode }) => {
  const { VITE_FLIGHT_SOCKET_URL } = loadEnv(mode, process.cwd(), 'VITE_');
  if (VITE_FLIGHT_SOCKET_URL) publicSocketUrl(VITE_FLIGHT_SOCKET_URL);
  return {
    base: './',
    plugins: [
      iwsdkDev(),
      {
        name: 'flight-server',
        configureServer(server) {
          if (server.httpServer) {
            const store = openLocalProfiles(resolve('.iwsdk', 'profiles', 'flight.sqlite'));
            attachFlightServer(server.httpServer, new HeadsetDiagnostics(resolve('.iwsdk', 'diagnostics', 'headsets-dev.jsonl')),
              undefined, store.profiles);
            server.httpServer.once('close', store.close);
          }
        },
      },
    ],
    // Parallel worktrees each take their own port; the IWSDK runtime does not move off a busy one.
    server: { host: '127.0.0.1', port: Number(process.env.FLIGHT_DEV_PORT) || 8081, open: false },
    resolve: { dedupe: ['three', '@pmndrs/uikit', '@pmndrs/uikit-horizon', '@pmndrs/uikit-lucide'] },
    optimizeDeps: { exclude: ['@babylonjs/havok'], esbuildOptions: { target: 'esnext' } },
    build: { target: 'esnext' },
  };
});
