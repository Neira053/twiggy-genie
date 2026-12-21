/**
 * End-to-end API tests against a running server (local or deployed):
 *   E2E_BASE_URL=http://localhost:3000 npm run test:e2e
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/e2e/**/*.e2e.test.ts"],
    testTimeout: 30000,
  },
});
