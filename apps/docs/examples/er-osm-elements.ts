import * as Example from "../src/Example.ts"

export default Example.make({
  id: "er-osm-elements",
  title: "OpenStreetMap's three elements",
  types: ["er"],
  features: ["mermaid"],
  level: 1,
  source: {
    from: "docs",
    cite: "OpenStreetMap Wiki, Elements",
    url: "https://wiki.openstreetmap.org/wiki/Elements",
    licence: "CC BY-SA 2.0"
  },
  story: "Nodes, ways and relations, the tags every element may carry, and a relation's members with their roles.",
  format: "mermaid",
  text: `erDiagram
  NODE {
    int id PK
    float lat
    float lon
  }
  WAY {
    int id PK
  }
  RELATION {
    int id PK
  }
  MEMBER {
    string type
    int ref
    string role
  }
  TAG {
    string k
    string v
  }
  WAY }o--|{ NODE : "lists in order"
  RELATION ||--|{ MEMBER : has
  NODE ||--o{ TAG : carries
  WAY ||--o{ TAG : carries
  RELATION ||--o{ TAG : carries`
})
