import { iwsdkDev } from '@iwsdk/vite-plugin-dev';
import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import { attachFlightServer } from './src/server/socket.ts';
import { HeadsetDiagnostics } from './src/server/headset-diagnostics.ts';
import { publicSocketUrl } from './src/shared/socket-url.ts';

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
            attachFlightServer(server.httpServer, new HeadsetDiagnostics(resolve('.iwsdk', 'diagnostics', 'headsets-dev.jsonl')));
          }
        },
      },
    ],
    server: { host: '127.0.0.1', port: 8081, open: false },
    resolve: { dedupe: ['three', '@pmndrs/uikit', '@pmndrs/uikit-horizon', '@pmndrs/uikit-lucide'] },
    optimizeDeps: { exclude: ['@babylonjs/havok'], esbuildOptions: { target: 'esnext' } },
    build: { target: 'esnext' },
  };
});
