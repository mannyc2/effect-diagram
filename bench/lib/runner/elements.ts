/**
 * elements: bench/ui/elements.ts's counting and totals over the kace diagrams, the corpus's flowcharts as boards and
 * every other corpus file as figures. Plain: it runs inside the runner's measured process.
 */
// pattern-exception: PAT-04 — the elements measure's drawing and counting, inside the runner's measured process (bench: measure.ts elements; no harness code inside a measurement)
/* oxlint-disable effecttsgo/async-function, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-record */
import type { Shown } from "../../probe.ts"
import { probeOf } from "../context.ts"
import { loadCorpus, type Run, timedLoad } from "./run.ts"

type Counted = { bytes: number; elements: number }
type Item = {
  name: string
  shipped: Counted
  form: Counted
  readings: number
  shifts: ReadonlyArray<string>
  refits: ReadonlyArray<number>
}

export const measureElements = async ({ ctx, fixture, spec }: Run) => {
  const probe = probeOf(await import(spec.probe))
  if (probe.elements === undefined) return { status: "unsupported" }
  const els = fixture("elements.json")
  const corpus = loadCorpus()
  const started = performance.now()
  const { value: e, ms: loadMs } = await timedLoad(() => probe.elements!(ctx))
  const count = (html: string): Counted => ({
    bytes: Buffer.byteLength(html),
    elements: (html.match(/<[a-zA-Z]/g) ?? []).length
  })
  const measured: Array<Item> = []
  const skipped: Array<string> = []
  const take = (name: string, shown: Shown | undefined): void => {
    if (shown === undefined) {
      skipped.push(name)
      return
    }
    const shipped = count(shown.shipped)
    const forms = (shown.forms ?? [shown.shipped]).map(count)
    const form = forms.reduce((best, next) => (next.bytes > best.bytes ? next : best))
    measured.push({
      name,
      shipped,
      form,
      readings: shown.readings ?? 0,
      shifts: (shown.shifts ?? []).map((s) => `${name} ${s}`),
      refits: shown.refits ?? []
    })
  }
  for (const { name, diagram } of els.kace as ReadonlyArray<{ name: string; diagram: any }>) {
    take(name, e.board(diagram))
  }
  ;(corpus.files[els.boards] as ReadonlyArray<string>).forEach((text, index) =>
    take(`flowchart ${index}`, e.boardFromMermaid(text))
  )
  const others = Object.keys(corpus.files).filter((file) => file.endsWith("-docs.json") && file !== els.boards).sort()
  for (const file of others) {
    ;(corpus.files[file] as ReadonlyArray<string>).forEach((text, index) =>
      take(`${file.replace("-docs.json", "")} ${index}`, e.figure(text))
    )
  }
  const total = (pick: (item: Item) => Counted): Counted =>
    measured.reduce(
      (sum, item) => ({ bytes: sum.bytes + pick(item).bytes, elements: sum.elements + pick(item).elements }),
      { bytes: 0, elements: 0 }
    )
  const ratioOf = (item: Item): number =>
    Math.max(item.shipped.bytes / item.form.bytes, item.shipped.elements / item.form.elements)
  const over = measured.filter((item) => ratioOf(item) > els.ratio + 0.005).map((item) => ({
    name: item.name,
    ratio: Number(ratioOf(item).toFixed(3))
  }))
  const boards = measured.filter((item) => item.readings > 0)
  const rooms = [els.rooms.desk, els.rooms.tablet, els.rooms.phone] as ReadonlyArray<number>
  const byKind = (prefix: (name: string) => boolean) => {
    const items = measured.filter((item) => prefix(item.name))
    return {
      examples: items.length,
      ...items.reduce(
        (sum, item) => ({ bytes: sum.bytes + item.shipped.bytes, elements: sum.elements + item.shipped.elements }),
        { bytes: 0, elements: 0 }
      )
    }
  }
  return {
    status: "ok",
    loadMs,
    wallMs: performance.now() - started,
    examples: measured.length,
    skipped,
    shipped: total((item) => item.shipped),
    oneForm: total((item) => item.form),
    overRatio: over,
    readings: measured.reduce((sum, item) => sum + item.readings, 0),
    shifts: measured.flatMap((item) => item.shifts),
    boards: boards.length,
    refits: Object.fromEntries(
      rooms.map((room) => [String(room), boards.filter((item) => item.refits.includes(room)).length])
    ),
    split: {
      kace: byKind((name) => name.startsWith("kace ")),
      flowcharts: byKind((name) => name.startsWith("flowchart ")),
      figures: byKind((name) => !name.startsWith("kace ") && !name.startsWith("flowchart "))
    },
    note: probe.notes?.elements
  }
}
