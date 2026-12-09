/**
 * An early figure for BUDGETS `parse` while no type reads Mermaid yet (step 6): Grammar's cost per line, read
 * through `Mermaid.read` dispatch with the test-only toy grammar (packages/effect-diagram/test/toy-mermaid.ts), over a
 * toy corpus the size of the docs corpus: one toy text per corpus text, with as many lines (522 texts, 5,109 lines).
 * Step 7 times the real corpus with probes/rewrite.ts, whose `parse` needs only ./Mermaid and the types' readers.
 *
 *   bun bench/measure.ts --worktree . --config bench/configs/rewrite.json --probe bench/probes/toy-read.ts \
 *     --only hot --out <file.json>
 *
 * A toy text is `toy`, then half its lines nodes with labels and half edges with labels between them (every ninth
 * line of that half a note); every text reads with no problem, so a failure is never timed as a read.
 *
 * Plain, as every probe is: it runs inside the processes the yardstick times (lib/runner.ts).
 */
// pattern-exception: PAT-04 — the probe runs inside the timed processes (bench: measure.ts's probe rows, layout to motion; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-record, effecttsgo/prefer-effect-string */
import type { Context, Corpus, Hot, HotOp, Probe } from "../probe.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- the probe reaches the package by path, untyped
type Any = any

/** A toy text of `lines` lines, the same statements in the same order for the same count. */
export const toyText = (lines: number): string => {
  const body = Math.max(0, lines - 1)
  const half = Math.ceil(body / 2)
  const out = ["toy"]
  for (let j = 0; j < body; j++) {
    if (j < half) out.push(`  node n${j} "Node number ${j}"`)
    else if (j % 9 === 8) out.push(`  note t${j} "a note on the node" on n0`)
    else out.push(`  n${(j - half) % half} --> n${(j - half + 1) % half} : step ${j}`)
  }
  return out.join("\n")
}

const probe: Probe = {
  name: "toy-read",
  notes: { hot: "parse only: Mermaid.read([toy]) over toy texts with the docs corpus's text and line counts" },
  hot: async (ctx: Context): Promise<Hot> => ({
    parse: async (corpus: Corpus): Promise<HotOp<ReadonlyArray<string>>> => {
      const toy: Any = await import(ctx.file("test/toy-mermaid.ts"))
      const Mermaid: Any = await import(ctx.entry("./Mermaid"))
      const read = Mermaid.read([toy.mermaid])
      const texts = Object.keys(corpus.files).sort().flatMap((file) =>
        (corpus.files[file] ?? []).map((text) => toyText(text.replace(/\n$/, "").split("\n").length))
      )
      for (const text of texts) {
        const r = read(text)
        if (r._tag !== "Success" || r.success.problems.length > 0) {
          throw new Error(`does not read: ${text.slice(0, 200)}`)
        }
      }
      return {
        items: texts.length,
        input: () => texts,
        run: (ts) => {
          for (const text of ts) read(text)
        }
      }
    }
  })
}

export default probe
