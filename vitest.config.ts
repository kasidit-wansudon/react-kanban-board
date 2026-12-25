import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['test/*.test.{ts,tsx}'], setupFiles: '@testing-library/jest-dom/vitest' },
})
