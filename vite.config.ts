import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localCliPlugin } from './server/localCliPlugin';
import { notebookPlugin } from './server/notebookPlugin';
import { chessComProxyPlugin } from './server/chessComProxyPlugin';

export default defineConfig(({ command, mode }) => {
  const isDevServer = command === 'serve' && mode !== 'test';
  const serverHost =
    process.env.CAISSA_HOST?.trim() || (isDevServer ? '0.0.0.0' : '127.0.0.1');

  if (
    isDevServer &&
    serverHost !== '127.0.0.1' &&
    serverHost !== 'localhost' &&
    process.env.CAISSA_ALLOW_LAN_API === undefined
  ) {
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
    },
    preview: {
      host: process.env.CAISSA_HOST?.trim() || '127.0.0.1',
      port: 4173,
    },
  };
});
