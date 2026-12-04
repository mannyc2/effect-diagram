import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const { data, value } = dataJson(
  "effect-issues.json",
  Schema.Struct({
    fetched: Schema.String,
    issues: Schema.Array(Schema.Struct({
      number: Schema.Finite,
      title: Schema.String,
      opened: Schema.String,
      labels: Schema.Array(Schema.String)
    }))
  })
)

// The 24 most recently opened of the open issues read that day, each in the column of the triage label it carries,
// and the unlabelled waiting in the first. A reader drags a card to triage their own copy; the repository is never
// written to. Each ticket links to its issue.
const columns = [
  { id: "untriaged", name: "Untriaged", label: undefined },
  { id: "bug", name: "Bug", label: "bug" },
  { id: "enhancement", name: "Enhancement", label: "enhancement" },
  { id: "proposal", name: "Needs proposal", label: "Needs Proposal" }
] as const
const triage = new Set<string>(columns.flatMap((c) => (c.label === undefined ? [] : [c.label])))
const recent = [...value.issues].sort((a, b) => b.number - a.number).slice(0, 24)
const columnOf = (labels: ReadonlyArray<string>) => {
  const label = labels.find((l) => triage.has(l))
  return columns.find((c) => c.label === label)?.id ?? "untriaged"
}

export default Example.make({
  id: "kanban-effect-issues",
  title: "Effect's open issues, triaged on your own copy",
  types: ["kanban"],
  features: ["json", "drag", "keyboard"],
  level: 2,
  source: {
    from: "data",
    cite:
      `GitHub, Effect-TS/effect's open issues on ${value.fetched} (gh issue list --state open --json number,title,labels,createdAt)`,
    url: "https://github.com/Effect-TS/effect/issues",
    at: value.fetched
  },
  story: `The ${recent.length} newest open issues, ${
    recent.filter((i) => columnOf(i.labels) === "untriaged").length
  } of them without a triage label yet. Drag a card, or move it with Space and the arrows, to triage your own copy; each ticket opens its issue.`,
  format: "json",
  data: [data],
  text: asJson(
    {
      title: "Effect's newest open issues",
      ticketBaseUrl: "https://github.com/Effect-TS/effect/issues/#TICKET#",
      columns: columns.map(({ id, name }) => ({ id, name })),
      cards: recent.map((i) => ({
        id: `i${i.number}`,
        name: i.title,
        column: columnOf(i.labels),
        ticket: String(i.number)
      }))
    }
  )
})
