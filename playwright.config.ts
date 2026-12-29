import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 30000,
  // Every test opens its own app on its own library, so they can run side by side.
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: 'line',
})
