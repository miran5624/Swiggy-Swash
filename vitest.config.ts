import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    exclude: ['reference/**', 'node_modules/**', 'dist/**'],
    environment: 'node',
  },
});
