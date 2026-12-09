// What each type says to a screen reader. `Diagram.describe` gives a model's plain-language description: the
// model's own `description` when it has one, else the type's own words (counts, names, ranges), else one made from
// the catalog: the title, each collection's count and the first labels. The views write it as the drawing's
// accessible description, and an agent's check answers it as the summary.
import * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"
import { prepareExample } from "../../src/draw.ts"
import type { Example } from "../../src/Example.ts"

/** Each example's description, by its first type. */
export const describeAll = (examples: ReadonlyArray<Example>) =>
  Array.map(examples, (e) => {
    const p = prepareExample(e)
    return { type: e.types[0] ?? "", id: e.id, said: Diagram.describe(p.diagram)(p.checked) }
  })
