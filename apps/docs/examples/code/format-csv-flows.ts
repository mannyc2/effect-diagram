// A CSV of flows as a Sankey. `Data.csv` maps a file's rows to a type's model, in an Effect: a Sankey's `table` takes
// `source,target,value` rows and names each node once, in the order it first appears. Mermaid's own sankey text is
// the same rows under a `sankey-beta` line, so the file and the text read to one model.
import * as Data from "effect-diagram/Data"
import { Sankey } from "effect-diagram/types/sankey"
import { mermaid } from "effect-diagram/types/sankey/mermaid"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { flows, text } from "../format-csv-flows.ts"

export const fromCsv = Data.csv(Sankey)(flows)
export const fromMermaid = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(text))
