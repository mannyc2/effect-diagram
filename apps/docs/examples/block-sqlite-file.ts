import * as Example from "../src/Example.ts"

// Page 1's regions in the order §1.6 gives a b-tree page's, wrapped into rows of six columns, each spanning about its
// share of the row; then the uses §1.2 lists for every other page, the b-tree page's four kinds as two.
export default Example.make({
  id: "block-sqlite-file",
  title: "Inside an SQLite database file: page 1's regions and every other page's uses",
  types: ["block"],
  features: ["mermaid", "room"],
  level: 2,
  source: {
    from: "docs",
    cite: "Database File Format, §1.2 Pages, §1.3 The Database Header and §1.6 B-tree Pages",
    url: "https://www.sqlite.org/fileformat.html",
    at: "2026-12-03",
    licence: "public domain (SQLite)"
  },
  story:
    "Page 1 holds the 100-byte database header, then the regions every b-tree page has: its header, the cell pointers, unallocated space, the cells filled from the end, a reserved region. At 390 px, where half the columns are still too wide, each grid takes one.",
  format: "mermaid",
  text: `block
  columns 1
  block:first
    columns 6
    firstName(["Page 1: the root of the sqlite_schema table"]):6
    header["database header: 100 bytes, on page 1 only"]:6
    btree["b-tree page header: 8 or 12 bytes"]:2
    pointers["cell pointer array: 2 bytes a cell"]:2
    unallocated["unallocated space"]:2
    content["cell content area, filled from the page's end"]:5
    reserved["reserved region"]:1
  end
  block:rest
    columns 2
    restName(["Every other page: one of these uses"]):2
    table["table b-tree page: interior or leaf"]
    index["index b-tree page: interior or leaf"]
    freelist["freelist page: trunk or leaf"]
    overflow["payload overflow page"]
    ptrmap["pointer map page"]
    lock["the lock-byte page"]
  end`
})
