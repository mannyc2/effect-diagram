import * as path from "node:path"
import { defineConfig } from "vitest/config"

// The microbenchmarks of the draw hot path (`bench/micro/*.bench.ts`), apart from the root config so that the gate's
// projects stay as they are: `bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts'`. They import the
// packages by name, as the tests do; the source condition resolves each entry to its TypeScript. One file at a time:
// a benchmark that shares the machine with another times the other.
const source = { conditions: ["@effect-diagram/source"] }

export default defineConfig({
  root: path.resolve(import.meta.dirname, "../.."),
  resolve: source,
  ssr: { resolve: source },
  test: {
    include: [],
    fileParallelism: false,
    testTimeout: 600_000,
    reporters: ["verbose"],
    // The collector callable (`globalThis.gc`), so a benchmark can start each batch on a collected heap.
    execArgv: ["--conditions=@effect-diagram/source", "--expose-gc"],
    experimental: { viteModuleRunner: false },
    benchmark: { include: ["bench/micro/**/*.bench.ts"] }
  }
})
