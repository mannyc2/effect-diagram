/**
 * An index of the trace bundles under a folder (`.cache/telemetry`), so a question over all of them (which run has this
 * trace, which froze on a lint, which drew from seed 7) reads one small file and not every bundle.
 *
 * Each bundle is a `Row`: its run, when it began and how long it took, whether something in it failed, what froze it,
 * its seeds, and the names, traces, parts and tags in it, each list bounded. The index is a cache: `.index.json` beside
 * the bundles, written whole beside itself and moved over, and never a bundle touched. A row holds while its file has
 * the size and the time it was read at; a file new or changed is read again alone, a file gone is dropped, and an index
 * that is missing, of another version or damaged is made again from the bundles.
 *
 * Only a host that says so writes it (`Persist`: the command). Anywhere else the rows are kept in memory (`Held`), so
 * the workbench's `GET` and an agent's tool call write nothing and still read each bundle once. A link that leads out of
 * the folder is passed over, as the workbench may read only inside it.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Telemetry from "../telemetry.ts"
import * as Bundle from "./bundle.ts"

/** The index's name, in the folder it is of. */
export const INDEX_FILE = ".index.json"

/** The most files indexed, the last written first; the rest are counted. */
export const MAX_FILES = 2048

/** The most traces, and the most span names, a row holds. */
const MAX_NAMES = 128

/** The most tags a row holds, and the most values of one. */
const MAX_TAGS = 32
const MAX_VALUES = 16

const Strings = Schema.Array(Schema.String)

/** One bundle, as the index holds it. */
export const Row = Schema.Struct({
  /** Its file, from the index's folder. */
  file: Schema.String,
  bytes: Schema.Finite,
  mtimeMs: Schema.Finite,
  service: Schema.String,
  run: Schema.String,
  startMs: Schema.Finite,
  durationMs: Schema.Finite,
  spans: Schema.Int,
  events: Schema.Int,
  hasErrors: Schema.Boolean,
  triggerReason: Schema.optionalKey(Schema.String),
  seeds: Strings,
  traceIds: Strings,
  spanNames: Strings,
  subsystems: Strings,
  tags: Schema.Record(Schema.String, Strings),
  /** The lists cut short, by name (`traceIds`, `tags`, `tags.width`): what they lack, only the bundle says. */
  clipped: Strings
})
export type Row = typeof Row.Type

/** A file that is no bundle, or one that does not read: kept so it is not read again until it changes. */
export const Unread = Schema.Struct({
  file: Schema.String,
  bytes: Schema.Finite,
  mtimeMs: Schema.Finite,
  reason: Schema.String
})
export type Unread = typeof Unread.Type

const Index = Schema.Struct({ version: Schema.Literal(1), rows: Schema.Array(Row), unread: Schema.Array(Unread) })

/** A folder's bundles, indexed. */
export interface Index {
  readonly rows: ReadonlyArray<Row>
  readonly unread: ReadonlyArray<Unread>
}

const codec = Schema.fromJsonString(Index)
const decode = Schema.decodeEffect(codec)
const encode = Schema.encodeEffect(codec)

/** Whether the index is written beside the bundles: off unless the host says so. */
export class Persist extends Context.Reference<boolean>("effect-diagram/dev/store/Persist", {
  defaultValue: () => false
}) {}

/** The folders' indexes this process has made, by path: the last `HELD` of them. */
export class Held extends Context.Reference<Map<string, Index>>("effect-diagram/dev/store/Held", {
  defaultValue: () => new Map()
}) {}
const HELD = 8

// ── A bundle as a row ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A seed's attribute names: a law's, a soak's. */
const SEEDS = ["seed", "soak.seed"] as const

/** What a run's meta says of the moment it was written, which tags no run. */
const isMoment = (key: string): boolean => String.startsWith("clock.")(key) || key === "triggerReason"

/** Every tag of a run and its values, as text: its meta's, and its spans' attributes'. */
const tagsOf = (bundle: Observe.TraceBundle): Record<string, ReadonlyArray<string>> => {
  const values = new Map<string, Set<string>>()
  const add = (attrs: Observe.Attrs) => {
    for (const [key, value] of Record.toEntries(attrs)) {
      if (isMoment(key)) continue
      const held = values.get(key)
      if (held === undefined) values.set(key, new Set([`${value}`]))
      else held.add(`${value}`)
    }
  }
  add(bundle.meta ?? {})
  for (const span of bundle.spans) add(span.attrs)
  for (const crumb of bundle.breadcrumbs ?? []) add(crumb.attributes)
  return Record.fromEntries(Array.map(Array.fromIterable(values), ([key, held]) => [key, Array.fromIterable(held)]))
}

/** Whether an event is a unit of work's wide event. */
const isWide = Observe.Event.isAnyOf(["WideEvent"])
/** Whether an event is a failure reported. */
const isFailure = Observe.Event.isAnyOf(["Failure"])

/** Every seed a run says it drew from: its tags', and its laws' wide events'. */
const seedsOf = (bundle: Observe.TraceBundle, tags: Readonly<Record<string, ReadonlyArray<string>>>) => {
  const told = Array.flatMap(bundle.entries, ({ event }) => {
    const seed = isWide(event) ? event.fields["seed"] : undefined
    return Predicate.isNumber(seed) || Predicate.isString(seed) ? [`${seed}`] : []
  })
  return Array.dedupe([...Array.flatMap(SEEDS, (key) => tags[key] ?? []), ...told])
}

/** Whether something in a run failed: a span, a unit of work, or a failure reported. */
const failed = (bundle: Observe.TraceBundle): boolean =>
  Array.some(bundle.spans, (s) => !s.ok) ||
  Array.some(
    bundle.entries,
    ({ event }) => isFailure(event) || (isWide(event) && !event.ok)
  )

/** When a run began, and how long what it holds lasted. */
const timesOf = (bundle: Observe.TraceBundle): { readonly startMs: number; readonly durationMs: number } => {
  let first = bundle.started > 0 ? bundle.started : Infinity
  let last = -Infinity
  const see = (from: number, to: number) => {
    first = Math.min(first, from)
    last = Math.max(last, to)
  }
  for (const s of bundle.spans) see(s.start, s.start + s.ms)
  for (const e of bundle.entries) see(e.at, e.at)
  for (const b of bundle.breadcrumbs ?? []) see(b.startMs, b.startMs)
  const startMs = Number.isFinite(first) ? first : 0
  return { startMs, durationMs: Number.isFinite(last) ? Math.max(0, last - startMs) : 0 }
}

/** The lists a row holds of a run. */
type Contents = Pick<Row, "traceIds" | "spanNames" | "subsystems" | "seeds" | "tags">

/** A run's names, traces, parts, seeds and tags, whole. */
const contentsOf = (bundle: Observe.TraceBundle): Contents => {
  const crumbs = bundle.breadcrumbs ?? []
  const spanNames = Array.dedupe([...Array.map(bundle.spans, (s) => s.name), ...Array.map(crumbs, (c) => c.name)])
  const tags = tagsOf(bundle)
  return {
    traceIds: Array.dedupe([...Array.map(bundle.spans, (s) => s.trace), ...Array.map(crumbs, (c) => c.traceId)]),
    spanNames,
    subsystems: Array.dedupe([
      ...(tags["subsystem"] ?? []),
      ...Array.filter(Array.map(spanNames, Observe.subsystemOf), Predicate.isNotUndefined)
    ]),
    seeds: seedsOf(bundle, tags),
    tags
  }
}

/** `contents` with each list bounded, and the names of those cut short. */
const bounded = (contents: Contents): Contents & { readonly clipped: ReadonlyArray<string> } => {
  const clipped: Array<string> = []
  const cut = (name: string, all: ReadonlyArray<string>, most: number) => {
    if (all.length > most) clipped.push(name)
    return Array.take(all, most)
  }
  const keys = cut("tags", Record.keys(contents.tags), MAX_TAGS)
  return {
    traceIds: cut("traceIds", contents.traceIds, MAX_NAMES),
    spanNames: cut("spanNames", contents.spanNames, MAX_NAMES),
    subsystems: cut("subsystems", contents.subsystems, MAX_NAMES),
    seeds: cut("seeds", contents.seeds, MAX_NAMES),
    tags: Record.fromEntries(
      Array.map(keys, (key) => [key, cut(`tags.${key}`, contents.tags[key] ?? [], MAX_VALUES)] as const)
    ),
    clipped
  }
}

/** A file as it was looked at: its name from the folder, its path, its size and when it was written. */
interface Found {
  readonly name: string
  readonly path: string
  readonly bytes: number
  readonly mtimeMs: number
}

const rowOf = ({ bytes, mtimeMs, name }: Found, bundle: Observe.TraceBundle): Row => {
  const reason = bundle.meta?.["triggerReason"]
  return {
    file: name,
    bytes,
    mtimeMs,
    service: bundle.service,
    run: bundle.run,
    ...timesOf(bundle),
    spans: bundle.spans.length,
    events: bundle.entries.length,
    hasErrors: failed(bundle),
    ...(reason === undefined ? {} : { triggerReason: `${reason}` }),
    ...bounded(contentsOf(bundle))
  }
}

// ── The index ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The bundles under `folder`, the last written first: none for a link out of it, or a file gone since it was listed. */
const filesIn = Effect.fn("effect-diagram/dev/store/files")(function*(folder: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.realPath(folder)
  const names = Array.filter(
    yield* fs.readDirectory(folder, { recursive: true }),
    (name) => Bundle.formatOf(name) !== undefined && path.basename(name) !== INDEX_FILE
  )
  const found = yield* Effect.forEach(names, (name) =>
    Effect.gen(function*() {
      const file = path.join(folder, name)
      if (!String.startsWith(`${root}${path.sep}`)(yield* fs.realPath(file))) return []
      const info = yield* fs.stat(file)
      if (info.type !== "File") return []
      const mtimeMs = Option.match(info.mtime, { onNone: () => 0, onSome: (at) => at.getTime() })
      return [{ name, path: file, bytes: Number(info.size), mtimeMs }]
    }).pipe(Effect.orElseSucceed((): ReadonlyArray<Found> => [])), { concurrency: 8 })
  return Array.sort(
    Array.flatten(found),
    Order.combine(
      Order.flip(Order.mapInput(Order.Number, (f: Found) => f.mtimeMs)),
      Order.mapInput(Order.String, (f: Found) => f.name)
    )
  )
})

/** The index there is, held in memory or beside the bundles: an empty one where there is none that reads. */
const keptFor = Effect.fnUntraced(function*(folder: string) {
  const held = (yield* Held).get(folder)
  if (held !== undefined) return held
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  return yield* fs.readFileString(path.join(folder, INDEX_FILE)).pipe(
    Effect.flatMap(decode),
    Effect.orElseSucceed((): Index => ({ rows: [], unread: [] }))
  )
})

/** Keeps `index` in memory, and beside the bundles where the host says so; an index that cannot be written is no failure. */
const keep = Effect.fnUntraced(function*(folder: string, index: Index, changed: boolean) {
  const held = yield* Held
  held.delete(folder)
  held.set(folder, index)
  for (const oldest of held.keys()) {
    if (held.size <= HELD) break
    held.delete(oldest)
  }
  if (!changed || !(yield* Persist)) return
  const path = yield* Path.Path
  const text = yield* Effect.orDie(encode({ version: 1, ...index }))
  yield* Effect.ignore(Telemetry.writeWhole(path.join(folder, INDEX_FILE), text))
})

/** What bringing an index up to date did. */
export interface Opened extends Index {
  /** How many files were read for it: those new or changed since it was made. */
  readonly read: number
  /** How many bundles were past `MAX_FILES`, and are not in it. */
  readonly past: number
}

/** The index of the bundles under `folder`, brought up to date: only the files new or changed are read. */
export const open = Effect.fn("effect-diagram/dev/store/open")(function*(given: string) {
  const path = yield* Path.Path
  const folder = path.resolve(given)
  const files = yield* filesIn(folder)
  const kept = yield* keptFor(folder)
  const rows = new Map(Array.map(kept.rows, (row) => [row.file, row] as const))
  const unread = new Map(Array.map(kept.unread, (file) => [file.file, file] as const))
  const same = (was: { readonly bytes: number; readonly mtimeMs: number } | undefined, file: Found) =>
    was !== undefined && was.bytes === file.bytes && was.mtimeMs === file.mtimeMs
  const now = { read: 0 }
  const each = yield* Effect.forEach(Array.take(files, MAX_FILES), (file) => {
    const row = rows.get(file.name)
    if (row !== undefined && same(row, file)) return Effect.succeed({ rows: [row], unread: [] })
    const none = unread.get(file.name)
    if (none !== undefined && same(none, file)) return Effect.succeed({ rows: [], unread: [none] })
    now.read++
    return Effect.match(Bundle.readBundle(file.path), {
      onFailure: ({ reason }) => ({
        rows: [],
        unread: [{ file: file.name, bytes: file.bytes, mtimeMs: file.mtimeMs, reason }]
      }),
      onSuccess: (bundle) => ({ rows: [rowOf(file, bundle)], unread: [] })
    })
  }, { concurrency: 4 })
  const index: Index = {
    rows: Array.flatMap(each, (e): ReadonlyArray<Row> => e.rows),
    unread: Array.flatMap(each, (e): ReadonlyArray<Unread> => e.unread)
  }
  const gone = kept.rows.length + kept.unread.length !== index.rows.length + index.unread.length
  yield* keep(folder, index, now.read > 0 || gone)
  return { ...index, read: now.read, past: Math.max(0, files.length - MAX_FILES) } satisfies Opened
})

// ── Asking it ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What picks runs: every part given must hold. */
export interface Query {
  /** Only these runs. */
  readonly runs?: ReadonlyArray<string> | undefined
  /** A trace the run holds. */
  readonly trace?: string | undefined
  /** Text in the name of a span it holds. */
  readonly name?: string | undefined
  /** A part of the library it ran (`layout`). */
  readonly subsystem?: string | undefined
  /** Tags it has, each with this value. */
  readonly where?: Readonly<Record<string, string>> | undefined
  /** Whether something in it failed. */
  readonly failed?: boolean | undefined
  /** What froze it: how the reason begins (`lint`, `jank`). */
  readonly kind?: string | undefined
  /** A seed it drew from. */
  readonly seed?: string | number | undefined
  /** The shortest it may be, in ms. */
  readonly minMs?: number | undefined
}

/** Whether a row is picked by what it says for certain: its run, its length, whether it failed, what froze it. */
const plainly = (row: Row, q: Query): boolean =>
  (q.runs === undefined || Array.contains(q.runs, row.run)) &&
  (q.minMs === undefined || row.durationMs >= q.minMs) &&
  (q.failed === undefined || row.hasErrors === q.failed) &&
  (q.kind === undefined || String.startsWith(q.kind)(row.triggerReason ?? ""))

/** The lists a query looks in and does not find in `contents`, by the names `Row.clipped` gives them. */
const lacking = (contents: Contents, q: Query): ReadonlyArray<string> => {
  const { name } = q
  const tags = Array.filter(
    Record.toEntries(q.where ?? {}),
    ([key, value]) => !Array.contains(contents.tags[key] ?? [], value)
  )
  return [
    ...(q.trace === undefined || Array.contains(contents.traceIds, q.trace) ? [] : ["traceIds"]),
    ...(name === undefined || Array.some(contents.spanNames, String.includes(name)) ? [] : ["spanNames"]),
    ...(q.subsystem === undefined || Array.contains(contents.subsystems, q.subsystem) ? [] : ["subsystems"]),
    ...(q.seed === undefined || Array.contains(contents.seeds, `${q.seed}`) ? [] : ["seeds"]),
    ...Array.map(tags, ([key]) => (Record.has(contents.tags, key) ? `tags.${key}` : "tags"))
  ]
}

/**
 * The rows a query picks, the latest run first. Where a row's lists were cut short and only what was cut could pick it,
 * its bundle is read to settle it, so a bounded index never answers no for a run that has what was asked.
 */
export const search = Effect.fn("effect-diagram/dev/store/search")(function*(folder: string, q: Query) {
  const path = yield* Path.Path
  const index = yield* open(folder)
  const picked = yield* Effect.forEach(Array.filter(index.rows, (row) => plainly(row, q)), (row) => {
    const missing = lacking(row, q)
    if (missing.length === 0) return Effect.succeed([row])
    if (!Array.every(missing, (list) => Array.contains(row.clipped, list))) return Effect.succeed([])
    return Effect.match(Bundle.readBundle(path.join(folder, row.file)), {
      onFailure: () => [],
      onSuccess: (bundle) => (lacking(contentsOf(bundle), q).length === 0 ? [row] : [])
    })
  }, { concurrency: 4 })
  const latest = Order.flip(Order.mapInput(Order.Number, (row: Row) => row.startMs))
  return { ...index, rows: Array.sort(Array.flatten(picked), latest), indexed: index.rows.length }
})
