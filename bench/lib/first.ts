/**
 * firstDraw / firstBoard: one fresh process from its start to the first SVG string (or board HTML) of the
 * flowchart fixture. measure.ts spawns it N times per runtime and subtracts the median of an empty spawn.
 *
 *   bun|node [flags] lib/first.ts <spec.json>
 *
 * spec: { what: "firstDraw" | "firstBoard", probe, run (lib/context.ts RunSpec), mermaid, out }. Writes one JSON
 * line to `out` with in-process times (performance.now() counts from the process's time origin, its start) and
 * exits at once, so the parent's wall time ends at the first output.
 *
 * Plain, end to end: the whole process is the measurement, timed by its parent from the spawn to the exit.
 */
// pattern-exception: PAT-04 — the whole process is firstDraw's and firstBoard's timed region (bench: measure.ts firstDraw and firstBoard; no harness code inside a measurement)
/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-json, effecttsgo/prefer-effect-string */
import * as fs from "node:fs"
import { makeContext, probeOf } from "./context.ts"

const spec = JSON.parse(fs.readFileSync(process.argv[2]!, "utf8"))
const t0 = performance.now()
try {
  const ctx = makeContext(spec.run)
  const probe = probeOf(await import(spec.probe))
  const load = probe[spec.what as "firstDraw" | "firstBoard"]
  if (load === undefined) {
    fs.writeFileSync(spec.out, JSON.stringify({ ok: false, unsupported: true }))
    process.exit(3)
  }
  const t1 = performance.now()
  // A loader may throw an Error named "Unsupported" when the modules it needs do not exist yet.
  const op = await load(ctx).catch((error: unknown) => {
    if (error instanceof Error && error.name === "Unsupported") {
      fs.writeFileSync(spec.out, JSON.stringify({ ok: false, unsupported: true, reason: error.message }))
      process.exit(3)
    }
    throw error
  })
  const t2 = performance.now()
  const out = await op(spec.mermaid)
  const t3 = performance.now()
  const isSvg = typeof out === "string" && out.trimStart().startsWith("<svg")
  const isHtml = typeof out === "string" && /<[a-zA-Z]/.test(out)
  if (spec.what === "firstDraw" ? !isSvg : !isHtml) {
    throw new Error(`no ${spec.what === "firstDraw" ? "SVG" : "HTML"} string came back`)
  }
  fs.writeFileSync(
    spec.out,
    JSON.stringify({
      ok: true,
      bytes: Buffer.byteLength(out),
      startMs: t0,
      probeMs: t1 - t0,
      importMs: t2 - t1,
      opMs: t3 - t2,
      sinceOriginMs: t3
    })
  )
  process.exit(0)
} catch (error) {
  fs.writeFileSync(
    spec.out,
    JSON.stringify({ ok: false, error: String((error as Error)?.stack ?? error).slice(0, 3000) })
  )
  process.exit(1)
}
