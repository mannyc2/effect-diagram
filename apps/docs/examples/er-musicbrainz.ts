import * as Example from "../src/Example.ts"

// The columns are a few of each table's, as CreateTables.sql has them; release_label, a table of its own, is drawn as
// the line between label and release, and artist_credit (with artist_credit_name) as the line from artist.
export default Example.make({
  id: "er-musicbrainz",
  title: "MusicBrainz's core entities, from the server's schema",
  types: ["er"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "data",
    cite:
      "musicbrainz-server admin/sql/CreateTables.sql at 226ae391: artist, release_group, release, label, release_label, medium, track, recording, work, l_recording_work; MusicBrainz Database / Schema",
    url:
      "https://github.com/metabrainz/musicbrainz-server/blob/226ae3911c9619fa52974b64c99c7c7f17f59450/admin/sql/CreateTables.sql",
    at: "2026-12-03",
    licence: "GPL-2.0-or-later"
  },
  story:
    "An abstract album, the release group, groups the releases one can buy; a release holds media, a medium lists tracks, and each track plays a recording, which l_recording_work links to the works it performs. Artists are credited through artist_credit, and labels name releases with a catalog number.",
  format: "mermaid",
  text: `erDiagram
  artist }|--o{ release_group : "credited through artist_credit"
  release_group ||--|{ release : "groups"
  release ||--o{ medium : "holds"
  label }o--o{ release : "release_label, with a catalog_number"
  medium ||--o{ track : "lists"
  track }o--|| recording : "plays"
  recording }o--o{ work : "l_recording_work"
  artist {
    int id PK
    uuid gid
    varchar name
    varchar sort_name
  }
  release_group {
    int id PK
    uuid gid
    varchar name
    int artist_credit FK
  }
  release {
    int id PK
    uuid gid
    varchar name
    int release_group FK
  }
  label {
    int id PK
    uuid gid
    varchar name
  }
  medium {
    int id PK
    int release FK
    int position
    int format FK
  }
  track {
    int id PK
    uuid gid
    int medium FK
    int recording FK
  }
  recording {
    int id PK
    uuid gid
    varchar name
    int length
  }
  work {
    int id PK
    uuid gid
    varchar name
  }`
})
