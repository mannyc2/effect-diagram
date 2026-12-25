import * as Array from "effect/Array"
import * as Order from "effect/Order"
import { defineConfig } from "vitest/config"
import { BaseSequencer, type TestSpecification } from "vitest/node"
import * as Soak from "./bench/soak/project.ts"

// Tests import the packages by name, as an app does; the source condition resolves each entry to its TypeScript.
// Vitest runs under Node (DECISIONS 10, the lead's default). `bun run ready` runs the projects as one run, each stage
// the files of its projects.
const source = { conditions: ["@effect-diagram/source"] }
const skip = ["**/node_modules/**", "**/dist/**"]

/**
 * The files of every project in one queue, the slowest of the last run first. Vitest's own order queues the projects
 * one after another by name, so a project's long files (the examples', the laws') could start once the others' had all
 * run, and the run waited on them at its end. A file with no result yet goes first and a failed one next, as vitest
 * has it; files alike keep vitest's order.
 */
class SlowestFirst extends BaseSequencer {
  override sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
    const rank = (spec: TestSpecification): readonly [number, number] => {
      const last = this.ctx.cache.getTestSpecificationResult(spec)
      return last === undefined ? [0, 0] : last.failed ? [1, -last.duration] : [2, -last.duration]
    }
    const byRank = Order.mapInput(Order.Tuple([Order.Number, Order.Number]), rank)
    return super.sort(files).then((ordered) => Array.sort(ordered, byRank))
  }
}

// A dev knob that is set turns the tests' telemetry on (apps/cli/test/dev/setup.ts); with none set, nothing loads.
const KNOBS = [
  "ED_OTLP_URL",
  "ED_DEVTOOLS_URL",
  "ED_SPAN_LOG",
  "ED_METRICS",
  "ED_OBSERVE",
  "ED_BUNDLE",
  "ED_FIBERS",
  "ED_WATCHDOG_MS",
  "ED_SCHEMA_JIT"
]
const told = Array.some(KNOBS, (knob) => !!process.env[knob])

export default defineConfig({
  resolve: source,
  ssr: { resolve: source },
  test: {
    setupFiles: told ? ["apps/cli/test/dev/setup.ts"] : [],
    // A timeout only guards against a hang; how fast a draw is belongs to the bench's rows. The law tests take about
    // 5 s on a quiet Mac and passed 30 s on a shared one at load 15 to 46, so the guard sits well above that.
    testTimeout: 120_000,
    sequence: { sequencer: SlowestFirst },
    projects: [
      {
        extends: true,
        test: {
          name: "effect-diagram",
          include: ["packages/effect-diagram/test/**/*.test.ts"],
          exclude: [...skip, "packages/effect-diagram/test/laws/**"]
        }
      },
      // Each package's own tests, beside its source: `bun run test --project packages packages/morph/test/` runs one's.
      {
        extends: true,
        test: {
          name: "packages",
          include: ["packages/*/test/**/*.test.ts"],
          exclude: [...skip, "packages/effect-diagram/**"]
        }
      },
      {
        extends: true,
        test: { name: "laws", include: ["packages/effect-diagram/test/laws/**/*.test.ts"], exclude: skip }
      },
      // The command's package: the bin itself, run on Bun.
      {
        extends: true,
        test: { name: "cli", include: ["apps/cli/test/**/*.test.ts"], exclude: skip }
      },
      {
        extends: true,
        test: { name: "bench", include: ["bench/test/**/*.test.ts"], exclude: [...skip, "bench/test/gone.test.ts"] }
      },
      { extends: true, test: { name: "gone", include: ["bench/test/gone.test.ts"], exclude: skip } },
      // The docs app: every example, the guides' code and the page documents (step 13).
      { extends: true, test: { name: "docs", include: ["apps/docs/test/**/*.test.ts"], exclude: skip } },
      // The examples: diagram types built on the public API alone, each with its own tests (Parcel, DESIGN-3 step 5).
      { extends: true, test: { name: "examples", include: ["examples/*/test/**/*.test.ts"], exclude: skip } },
      // The soak (bench/soak): only when a run names it, `--project soak` (`bun run soak`).
      ...Soak.projects(process.argv)
    ]
  }
})
