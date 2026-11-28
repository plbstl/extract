import { configDefaults, defineConfig } from "vitest/config"

// `test` stays pure and cached; integration files run in their own task.
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "**/*.int.test.ts"] },
})
