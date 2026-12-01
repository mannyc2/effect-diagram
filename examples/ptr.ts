/**
 * What feeds Product Tracking and Reporting, and what it feeds, as three columns: where its scans and files come
 * from, the system, and where its tracking goes, each line from a public source.
 *
 * @since 0.1.0
 */
import { Flowchart } from "../src/types/index.ts"

const FED = "PostalPro, Product Tracking and Reporting"

/**
 * What feeds Product Tracking and Reporting and what it feeds, as three columns: where its data comes from, the
 * system, and where its tracking goes.
 *
 * @stability stable
 * @category examples
 * @since 0.1.0
 */
export const feeds = Flowchart.make({
  title: "What feeds Product Tracking and Reporting, and what it feeds",
  lanes: { in: {}, system: {}, out: {} },
  layout: {
    type: "columns",
    widths: { in: 230, system: 280, out: 272 },
    align: "center",
    margin: 10,
    gap: 120,
    row: 52,
    rowGap: 18,
    sizes: { ptr: { height: 172 } }
  },
  nodes: {
    files: { label: "Mailers’ files", kind: "file", lane: "in" },
    scanners: { label: "Handheld scanners", kind: "scan", lane: "in" },
    retail: { label: "Retail equipment", kind: "package", lane: "in" },
    machines: { label: "Processing machines", kind: "layers", lane: "in" },
    systems: { label: "Other USPS systems", kind: "link", lane: "in" },
    ptr: { label: "PTR", note: "Product Tracking and Reporting", kind: "system", lane: "system" },
    site: { label: "USPS.com and Informed Delivery", kind: "globe", lane: "out" },
    api: { label: "Tracking API and webhooks", kind: "share", lane: "out" },
    extracts: { label: "Extract files to mailers", kind: "file", lane: "out" },
    apv: { label: "Automated Package Verification", kind: "target", lane: "out" }
  },
  edges: [
    { from: "files", to: "ptr", source: FED },
    { from: "scanners", to: "ptr", source: FED },
    { from: "retail", to: "ptr", source: FED },
    { from: "machines", to: "ptr", source: FED },
    { from: "systems", to: "ptr", source: FED },
    { from: "ptr", to: "site", source: FED },
    { from: "ptr", to: "api", source: FED },
    { from: "ptr", to: "extracts", source: FED },
    { from: "ptr", to: "apv", source: "OIG, Automated Package Verification, 2026" }
  ]
})
