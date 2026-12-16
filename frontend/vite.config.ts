import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // In production CloudFront routes /api to the backend; locally Vite does the same.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
