import * as Example from "../src/Example.ts"

export default Example.make({
  id: "usecase-gtfs-realtime",
  title: "Who uses GTFS Realtime, and for what",
  types: ["usecase"],
  features: ["yaml"],
  level: 2,
  source: {
    from: "spec",
    cite:
      "GTFS Realtime Reference (version 2.0): its introduction and message FeedEntity; Feed Entities overview, Usage of Trip Updates and Service Alerts",
    url: "https://gtfs.org/documentation/realtime/reference/",
    at: "2026-12-03",
    licence: "Apache-2.0"
  },
  story:
    "A transit agency produces three kinds of realtime data, the experimental shapes, stops and trip modifications aside; a consuming application reads them, and must use both trip updates and service alerts, of alerts only those whose effect is NO_SERVICE, to make routing decisions.",
  format: "yaml",
  text: `title: Who uses GTFS Realtime
actors:
  - { id: agency, label: Transit agency }
  - { id: app, label: Consuming application }
boundaries:
  - { id: feed, label: A GTFS Realtime feed }
useCases:
  - { id: trips, label: "Trip\\nupdates", boundary: feed }
  - { id: alerts, label: "Service\\nalerts", boundary: feed }
  - { id: vehicles, label: "Vehicle\\npositions", boundary: feed }
  - { id: routing, label: Make routing decisions }
notes:
  - { id: noService, text: "Only alerts whose effect is NO_SERVICE", for: alerts }
relationships:
  - { from: app, to: routing }
  - { from: routing, to: trips, type: include }
  - { from: routing, to: alerts, type: include }
  - { from: app, to: vehicles }
  - { from: trips, to: agency, head: none }
  - { from: alerts, to: agency, head: none }
  - { from: vehicles, to: agency, head: none }`
})
