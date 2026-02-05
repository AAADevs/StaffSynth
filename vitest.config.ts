import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'server',
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: true,
  },
});
