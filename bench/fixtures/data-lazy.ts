// A page that reads the JSON an agent writes, of any type, through `Format.read`. `Types.layerLazyAll` loads each type
// and its model's Schema the first time a text is of it, so the page loads no type at first, and its one runtime
// keeps what it loads. test/load.test.ts splits it as a bundler does and finds each type in chunks of its own.
import { Layer, ManagedRuntime } from "effect"
import * as Core from "../../src/index.ts"
import { Json } from "../../src/formats/Json.ts"
import { layerLazyAll } from "../../src/types/index.ts"

const page = ManagedRuntime.make(Core.Format.Formats.layer([Json]).pipe(Layer.provide(layerLazyAll)))

/** The diagrams a JSON text holds, and what kept any of it from being read. */
export const read = (text: string) => page.runPromise(Core.Format.read({ text, format: "json" }))
