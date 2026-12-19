import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/* Added to the built page only. connect-src 'self' means the browser itself blocks sending code to any other site. */
const CSP = "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

export default defineConfig({
  base: './',
  plugins: [react(), {
    name: 'content-security-policy', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  }],
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.{js,ts}'] },
});
