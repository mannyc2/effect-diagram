/** The four styles by name: `Look.layer(all.riso)`. */
import { blueprint } from "./looks/blueprint.ts"
import { engraved } from "./looks/engraved.ts"
import { poster } from "./looks/poster.ts"
import { riso } from "./looks/riso.ts"

export { border } from "./looks/blueprint.ts"
export { sky, stamp } from "./looks/engraved.ts"
export { blueprint, engraved, poster, riso }

export const all = { poster, engraved, blueprint, riso } as const
