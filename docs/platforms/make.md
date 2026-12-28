# Make

Read on 28 December 2026.

## Address, key and plans

| Fact                  | Value                                                                                                          | Source                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Base URL              | `https://<zone>/api/v2`                                                                                        | https://developers.make.com/api-documentation/pagination-sorting-filtering/pagination-and-sorting.md |
| Zones                 | `eu1.make.com`, `eu2.make.com`, `us1.make.com`, `us2.make.com`, `eu1.make.celonis.com`, `us1.make.celonis.com` | https://developers.make.com/api-documentation/api-reference/scenarios.md                             |
| Header                | `Authorization: Token <token>`. OAuth 2.0 on request                                                           | https://developers.make.com/api-documentation/authentication.md                                      |
| Plan                  | a token can be made only for an organisation on a paid plan                                                    | https://help.make.com/api-key.md                                                                     |
| Token life            | 90 days by default, 1 year at most. It belongs to one organisation and one zone                                | same                                                                                                 |
| Rate limit per minute | Core 60, Pro 120, Teams 240, Enterprise 1,000. Then 429                                                        | https://developers.make.com/api-documentation/getting-started/rate-limiting.md                       |
| Paging                | `pg[limit]`, `pg[offset]`, `pg[sortBy]`, `pg[sortDir]`. Logs also take `pg[last]`                              | https://developers.make.com/api-documentation/pagination-sorting-filtering/pagination-and-sorting.md |

Nonefell must warn before a token expires, or it goes blind.

Scopes: `scenarios:read` and `dlqs:read` to read. `scenarios:run` and `dlqs:write` only for replay. https://developers.make.com/api-documentation/authentication/api-scopes-overview.md

## The API does not return record contents of normal runs

- `GET /scenarios/{id}/executions/{executionId}` gives status, scenario outputs and an error with the module that caused it. It has no bundles. https://developers.make.com/api-documentation/api-reference/scenarios/logs.md
- Bundles come only for incomplete executions, through `/dlqs/{id}/bundle`. https://developers.make.com/api-documentation/api-reference/incomplete-executions.md
- For a green run you get counts per module, not records. To follow a record, read both ends or add a receipt step.

## Scenarios and blueprints

| Call                                           | Returns                                                                               | Source                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /scenarios?teamId=` or `?organizationId=` | list, with `isActive`, `isPaused`, `isinvalid`, `dlqCount`, `lastEdit`, `usedModules` | https://developers.make.com/api-documentation/api-reference/scenarios.md            |
| `GET /scenarios/{id}`                          | details, no blueprint                                                                 | same                                                                                |
| `GET /scenarios/{id}/blueprint`                | current blueprint. `blueprintId` gives an older one, `draft=true` the draft           | https://developers.make.com/api-documentation/api-reference/scenarios/blueprints.md |
| `GET /scenarios/{id}/blueprints`               | versions with date and draft flag, 60 days back at most                               | same                                                                                |

## Logs

Source: https://developers.make.com/api-documentation/api-reference/scenarios/logs.md

- `GET /scenarios/{id}/logs`: filters `from` and `to` in milliseconds, `status` (1 success, 2 warning, 3 error) or `displayStatus`, `executionName`, `operationsFrom`, `operationsTo`, `showCheckRuns`.
- Fields: `id`, `imtId`, `timestamp`, `duration`, `operations`, `transfer`, `centicredits`, `type`, `instant`, `status`, `detail`.
- Entries of type `modify` record edits. They help tie a loss to a change.
- `GET /scenarios/{id}/modules/{moduleId}/logs`: per run, `executionId`, `status`, `bundles`, `size`, `warning`, `error`. A module whose `bundles` falls to 0 is the best sign of loss that Make offers.
- Runs that found nothing new are hidden unless `showCheckRuns=true`.
- How long history is kept depends on the plan. The pricing page could not be read, so the days are not confirmed. https://help.make.com/scenario-history.md

## Incomplete executions

Source: https://developers.make.com/api-documentation/api-reference/incomplete-executions.md

| Call                           | Does                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------- |
| `GET /dlqs?scenarioId=`        | list with `reason`, `created`, `resolved`, `retry`, `attempts`, `executionId`. Filter by `status` |
| `GET /dlqs/{id}`               | one item                                                                                          |
| `GET /dlqs/{id}/bundle`        | the stored data                                                                                   |
| `GET /dlqs/{id}/blueprint`     | the blueprint at the time                                                                         |
| `GET /dlqs/{id}/logs`          | past attempts                                                                                     |
| `PATCH /dlqs/{id}`             | change the stored blueprint before a retry                                                        |
| `POST /dlqs/{id}/retry`        | retry with the blueprint from when it failed                                                      |
| `POST /dlqs/retry?scenarioId=` | `ids`, or `all` with `exceptIds`                                                                  |

## Replay of any run, including green ones

- `POST /scenarios/{id}/executions/{executionId}/replay` and `POST /scenarios/{id}/replay`, up to 100 a call. https://developers.make.com/api-documentation/api-reference/scenarios.md
- It uses the original trigger data with the **latest** version. The scenario must be active.
- Data passes through every module again, including those that worked. https://help.make.com/scenario-run-replay.md
- So it can repeat writes. Offer it only when every write in the flow is protected.
- It is available on all plans in the app. Same page. Whether runs with confidential data can be replayed is not confirmed.

## Blueprint

```
{ "name", "flow": [module], "metadata": { "version", "scenario": {settings}, "designer", "zone" } }
module: { "id", "module": "app:Action", "version", "parameters", "mapper", "filter", "metadata", "routes", "onerror" }
```

- `parameters` holds fixed choices such as the connection. `mapper` holds mapped values like `{{1.email}}`, where 1 is a module id.
- `filter` is `{ name, conditions }` and sits on the module after it.
- A router is `builtin:BasicRouter` with `routes: [{ "flow": [...] }]`. An error handler is a list in `onerror`.
- `flow`, `mapper`, `onerror` and `metadata` are in the API reference: https://developers.make.com/api-documentation/api-reference/scenarios/blueprints.md. `filter`, `designer` and `zone` were seen in one public export: https://github.com/amaynez/Make.com-to-AWS/blob/main/VBliss_Blog/blueprint.json. `routes` and the conditions format, `[[{ "a", "o", "b" }]]`, were seen in another: https://github.com/geekalyssa/make.com-projects/blob/HEAD/clinic-weekly-reminders-pack/04_track_campaign_sent.json

## Error handlers: the names on screen have changed

| In the file        | On screen now | Effect                                                                                                  | Run shows             |
| ------------------ | ------------- | ------------------------------------------------------------------------------------------------------- | --------------------- |
| `builtin:Ignore`   | **Skip**      | drops the bundle and goes on                                                                            | **success**           |
| `builtin:Resume`   | Resume        | goes on with substitute values                                                                          | success not confirmed |
| `builtin:Break`    | **Retry**     | stores the run for later. `retry`, `count`, `interval` in minutes. 3 tries, 15 minutes apart by default | incomplete execution  |
| `builtin:Commit`   | Commit        | stops, keeps what was done                                                                              | not confirmed         |
| `builtin:Rollback` | Rollback      | stops and undoes modules that support it. A sent email stays sent                                       | error                 |

Sources: https://github.com/integromat/make-skills/blob/HEAD/skills/make-scenario-building/references/error-handling.md , https://help.make.com/skip-error-handler.md , https://help.make.com/retry-error-handler.md , https://help.make.com/resume-error-handler.md , https://help.make.com/commit-error-handler.md , https://help.make.com/rollback-error-handler.md , https://help.make.com/automatic-retry-of-incomplete-executions.md

`builtin:ThrowError` and `builtin:ThrowWarning` also exist (first link).

## Scenario settings and how they lose data

Set in `metadata.scenario`. Screen names are from https://help.make.com/scenario-settings.md. `maxErrors`, `dlq` and `sequential` are explained in the Make repository linked above. The other matches are made by name and are marked *.

| Key                       | On screen                                       | How data gets lost                                                                                                                 |
| ------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `dlq`                     | Store incomplete executions. **Off by default** | off: a failed run stops and rolls back, and its data is not kept                                                                   |
| `dataloss` *              | Discard data if storage is full                 | on: new failures are thrown away when storage is full. Off: the scenario is switched off instead                                   |
| `sequential`              | Process data in order                           | one stored failure stops every later run until it is resolved                                                                      |
| `maxErrors`               | Errors before deactivation                      | the scenario switches off after this many errors in a row. One that starts with an instant trigger switches off at the first error |
| `autoCommit` *            | Commit after each module                        | on: earlier writes stay when a later module fails, leaving half a record                                                           |
| `autoCommitTriggerLast` * | Commit trigger last                             | order of the commit phase only                                                                                                     |
| `confidential` *          | Keep data confidential                          | run data is not kept, so there is little to investigate                                                                            |
| `freshVariables` *        | Use updated variable values                     | a retry can run with values other than the original ones                                                                           |
| `roundtrips`              | Cycles per run                                  | the API says it is deprecated and always 1. The help page still describes it                                                       |

Other traps:

- An error in the **first** module stores nothing unless that module has a Retry handler. Nor do errors in the start or rollback phase, or runs over the time limit. https://help.make.com/errors-that-dont-create-incomplete-executions.md
- Incomplete executions are off by default. https://help.make.com/incomplete-executions.md
