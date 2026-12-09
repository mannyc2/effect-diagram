import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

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
const triage = new Set<string>(Array.flatMap(columns, (c) => (c.label === undefined ? [] : [c.label])))
const recent = [...value.issues].sort((a, b) => b.number - a.number).slice(0, 24)
const columnOf = (labels: ReadonlyArray<string>) => {
  const label = Option.getOrUndefined(Array.findFirst(labels, (l) => triage.has(l)))
  return Option.match(Array.findFirst(columns, (c) => c.label === label), {
    onNone: () => "untriaged",
    onSome: (c) => c.id
  })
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
    Array.countBy(recent, (i) => columnOf(i.labels) === "untriaged")
  } of them without a triage label yet. Drag a card, or move it with Space and the arrows, to triage your own copy; each ticket opens its issue.`,
  format: "json",
  data: [data],
  text: Example.json(
    {
      title: "Effect's newest open issues",
      ticketBaseUrl: "https://github.com/Effect-TS/effect/issues/#TICKET#",
      columns: Array.map(columns, ({ id, name }) => ({ id, name })),
      cards: Array.map(recent, (i) => ({
        id: `i${i.number}`,
        name: i.title,
        column: columnOf(i.labels),
        ticket: String(i.number)
      }))
    }
  )
})
