import { defineConfig } from "vitest/config"

import { integrationEnv } from "@workspace/db/testing"

export default defineConfig({
  test: {
    include: ["src/**/*.int.test.ts"],
    // The files share one database and one Redis db, and the flush test empties it.
    fileParallelism: false,
    env: integrationEnv(),
    testTimeout: 30_000,
  },
})
