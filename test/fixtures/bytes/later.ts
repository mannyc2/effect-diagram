// Words the lazy page loads only when asked. They read the table too, so a bundler that splits the page puts
// the table in a chunk of its own, which the page's chunk imports at once.
import { table } from "./b.ts"

export const later = `${Object.keys(table).length} manifest postage refund adjustment warning collected sampled intercepted abandoned disposed forwarded processed sorted weighed measured rated charged settled`
