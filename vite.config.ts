import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localCliPlugin } from './server/localCliPlugin.ts';
import { notebookPlugin } from './server/notebookPlugin.ts';
import { chessComProxyPlugin } from './server/chessComProxyPlugin.ts';

export default defineConfig(({ command, mode }) => {
  const isDevServer = command === 'serve' && mode !== 'test';
  const serverHost =
    process.env.CAISSA_HOST?.trim() || (isDevServer ? '::' : '127.0.0.1');
  const isLanHost =
    serverHost !== '127.0.0.1' && serverHost !== 'localhost' && serverHost !== '::1';

  if (isDevServer && isLanHost && process.env.CAISSA_ALLOW_LAN_API === undefined) {
    process.env.CAISSA_ALLOW_LAN_API = '1';
  }

  return {
    plugins: [react(), tailwindcss(), localCliPlugin(), notebookPlugin(), chessComProxyPlugin()],
    optimizeDeps: {
      exclude: ['onnxruntime-web'],
    },
    server: {
      host: serverHost,
      port: 5173,
      // Allow Tailscale MagicDNS / LAN hostnames (e.g. http://joseph:5173, *.ts.net) in LAN dev mode
      allowedHosts: isLanHost ? true : undefined,
    },
    preview: {
      host: process.env.CAISSA_HOST?.trim() || '127.0.0.1',
      port: 4173,
    },
  };
});
