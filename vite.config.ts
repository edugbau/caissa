import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localCliPlugin } from './server/localCliPlugin';
import { notebookPlugin } from './server/notebookPlugin';

const serverHost = process.env.CAISSA_HOST?.trim() || '127.0.0.1';

export default defineConfig({
  plugins: [react(), tailwindcss(), localCliPlugin(), notebookPlugin()],
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  server: {
    host: serverHost,
    port: 5173,
  },
  preview: {
    host: serverHost,
    port: 4173,
  },
});
