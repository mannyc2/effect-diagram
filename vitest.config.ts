import { defineConfig } from "vitest/config"

// The tests import the package by its name, `effect-diagram` and its subpaths, as an app does. The source
// condition resolves each entry to its TypeScript file, as package.json's exports name it, so a test reads only
// what that entry exports.
export default defineConfig({
  resolve: { conditions: ["@effect-diagram/source"] },
  ssr: { resolve: { conditions: ["@effect-diagram/source"] } },
  test: {
    include: ["test/**/*.test.ts"],
    // Each property test draws a hundred random diagrams: up to three or four seconds alone, and
    // longer while `bun run check` runs the other gates beside it, past vitest's default of five.
    testTimeout: 30_000
  }
})
