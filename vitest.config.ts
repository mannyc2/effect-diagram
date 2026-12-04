import { defineConfig } from "vitest/config"

// Tests import the packages by name, as an app does; the source condition resolves each entry to its TypeScript.
// Vitest runs under Node (DECISIONS 10, the lead's default). `bun run ready` runs each project as its own stage.
const source = { conditions: ["@effect-diagram/source"] }
const skip = ["**/node_modules/**", "**/dist/**"]

export default defineConfig({
  resolve: source,
  ssr: { resolve: source },
  test: {
    testTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: "effect-diagram",
          include: ["packages/effect-diagram/test/**/*.test.ts"],
          exclude: [...skip, "packages/effect-diagram/test/laws/**"]
        }
      },
      {
        extends: true,
        test: { name: "laws", include: ["packages/effect-diagram/test/laws/**/*.test.ts"], exclude: skip }
      },
      {
        extends: true,
        test: { name: "bench", include: ["bench/test/**/*.test.ts"], exclude: [...skip, "bench/test/gone.test.ts"] }
      },
      { extends: true, test: { name: "gone", include: ["bench/test/gone.test.ts"], exclude: skip } },
      // The docs app: every example, the guides' code and the page documents (step 13).
      { extends: true, test: { name: "docs", include: ["apps/docs/test/**/*.test.ts"], exclude: skip } }
    ]
  }
})
