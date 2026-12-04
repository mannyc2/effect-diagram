import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { text } from "./code/format-csv-series.ts"

export default Example.make({
  id: "format-csv-series",
  title: "A CSV file as an XY chart",
  types: ["xychart"],
  features: ["csv"],
  level: 2,
  source: {
    from: "data",
    cite: "NOAA Global Monitoring Laboratory, Mauna Loa CO₂ annual mean (co2_annmean_mlo.csv)",
    url: "https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_annmean_mlo.csv",
    at: "2026-12-03",
    licence: "public domain (NOAA GML; cite the data providers as the file asks)"
  },
  story:
    "NOAA's file as published: Data.csv reads it into an XY chart's model, the first column naming the rows and the next a series, as the type's Schema says; the years become a numeric axis, so 67 of them fit a phone. The text below is the Mermaid the library wrote from that model.",
  format: "mermaid",
  text,
  data: [data("co2-annmean-mlo.csv")],
  code: code("format-csv-series.ts")
})
