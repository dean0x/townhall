import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['reflect-metadata'],
    // Force sequential test execution to prevent resource exhaustion
    fileParallelism: false,
    pool: 'threads',
    maxWorkers: 1,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'dist/',
        'tests/',
        '**/*.test.ts',
        '**/*.spec.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@core': resolve(root, './src/core'),
      '@application': resolve(root, './src/application'),
      '@infrastructure': resolve(root, './src/infrastructure'),
      '@interfaces': resolve(root, './src/interfaces'),
      '@shared': resolve(root, './src/shared'),
    },
  },
});
