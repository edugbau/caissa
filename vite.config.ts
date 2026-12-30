import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localCliPlugin } from './server/localCliPlugin';

export default defineConfig({
  plugins: [react(), tailwindcss(), localCliPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
