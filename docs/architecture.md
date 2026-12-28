# Architecture

```mermaid
flowchart LR
  subgraph browser[In the browser]
    show[Showpiece] --> world
    check[Weak spots page] --> flowmap
    app[Control room]
  end
  subgraph node[One Node process]
    api[API] --> watch[Watching]
    api --> put[Putting back]
    watch --> engine
    put --> engine
    watch --> conn[Connectors]
    put --> conn
  end
  app --> api
  engine[engine<br/>pure] --> flowmap[flowmap<br/>pure]
  world[world<br/>invented shops] --> engine
  watch --> files[(One SQLite file<br/>per client)]
  conn --> start[Where records start]
  conn --> far[Where they arrive]
  conn --> log[n8n, Make]
  watch -. after each round .-> outside[A watcher outside]
```

| Folder                | What it is                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/flowmap`    | Reads n8n and Make files. Understands expressions without running them. Compares versions, finds weak spots, writes the handover page |
| `packages/engine`     | Drafts promises, matches records, judges them, finds causes, plans what may be put back. Knows no clock, network or storage           |
| `packages/connectors` | One file per kind of place, one shared contract                                                                                       |
| `packages/world`      | An invented shop, a small machine that runs n8n files, and the week in the showpiece                                                  |
| `packages/service`    | The process that watches: rounds, storage, permissions, alerts, reports                                                               |
| `apps/web`            | The public pages and the control room                                                                                                 |
| `lab`                 | Failing workflows for a real n8n, and the run logs they left                                                                          |

## One round

Every minute, for each flow: read what is new at the start, at each destination and in the run log. Turn it into prints. Judge every record that isn't settled. Explain the ones that went wrong, and group them. Close incidents that healed. Then tell the watcher outside that the round was finished.

Readings overlap by two minutes, and every row is stored under the ID it has at its place. So reading something twice changes nothing.

## Data model

```mermaid
erDiagram
  FLOW ||--o{ DEPARTURE : "starts"
  FLOW ||--o{ ARRIVAL : "expects"
  FLOW ||--o{ RUN : "has"
  FLOW ||--o{ VERSION : "went through"
  FLOW ||--o{ INCIDENT : "suffers"
  DEPARTURE |o--o{ ARRIVAL : "is matched with"
  INCIDENT ||--o{ DEPARTURE : "touches"
  INCIDENT ||--o{ REPLAY : "is repaired by"
  REPLAY ||--o{ SEND : "consists of"
  DEPARTURE {
    text id
    text key "a print"
    json cells "prints, no values"
    text state
  }
  SEND {
    text key "same for every attempt"
    text state
    int attempts
  }
```

## If Nonefell itself stops

`/alive` answers with an error when the last round is more than five minutes old. Nonefell can also call an address of yours after each finished round, for example a check at Healthchecks.io, which alarms you when the calls stop.
