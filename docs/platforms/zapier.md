# Zapier

Read on 28 December 2026.

## There is now a documented way to read runs

This changed in 2026. Older forum answers say it is impossible.

Zapier now has two kinds of Zap: Classic Zaps, and Next Gen Zaps, which are backed by code. Each has its own history.

### Classic Zaps

| Fact      | Value                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------- |
| Call      | `GET https://api.zapier.com/v2/zap-runs`                                                                                  |
| Filters   | `from_date` (last 30 days if left out), `to_date`, `zap_id`, `statuses`, `search`, `limit` (10 by default), `offset`      |
| Statuses  | delayed, scheduled, pending, error, error_handled, halted, throttled, held, filtered, skipped, success                    |
| Each run  | `id`, `zap_id`, `zap_title`, `start_time`, `end_time`, `status`, `steps`, and `data_in` and `data_out`, which may be null |
| Each step | `status` and `start_time` in the schema. The example also shows data in and out                                           |
| Scope     | `zap:runs`                                                                                                                |
| State     | marked experimental                                                                                                       |

Source: https://docs.zapier.com/api-reference/workflow/experimental/get-zap-runs.md

`zap:runs` reads Classic Zap history. `zap:all` reads all of a user's Classic Zaps with every step's inputs. https://docs.zapier.com/powered-by-zapier/api-reference/oauth-scopes.md

### Who can call it

- **For other people's accounts**: OAuth client details appear only after an app is published in Zapier's public directory. The API description also speaks of being approved. https://docs.zapier.com/powered-by-zapier/authentication/methods/user-access-token.md
- **For your own account**: anyone can create client credentials under "SDK credentials". Zapier says the tokens give access to all public APIs as that user. Off by default on Enterprise. https://docs.zapier.com/api-reference/overview.md
- **Not confirmed**: whether such a personal token is accepted by `/v2/zap-runs`. The documented token request asks for scope `external`, while the endpoint asks for `zap:runs`. Test it with one real account before promising anything.
- These personal credentials cannot be limited to reading, going by the page above. Treat them like a password. They are a poor thing to ask a client for.

### Next Gen Zaps

- The Zapier SDK and CLI, in beta, have `list-workflow-runs`, `get-workflow-run` and `list-workflow-versions`. They use the same personal credentials. https://docs.zapier.com/sdk/cli-reference.md
- The list leaves out each run's output. Fetch the run to get it.
- History shows the version each run used. https://docs.zapier.com/zaps/review-the-run-history-of-a-zap.md

### By hand

Classic history is guaranteed for 60 days and shows up to 10,000 runs. https://help.zapier.com/hc/en-us/articles/8496291148685 . It can be exported by email as CSV or JSON, up to 5,000 runs at a time (read in search results). https://help.zapier.com/hc/en-us/articles/8496294549005

## What to build

1. Default: watch both ends and add one receipt step. It works for every user and needs no Zapier key.
2. Optional: import an exported history file.
3. Later: a direct connection for your own account, if the test above passes.

## Receipt step: Webhooks by Zapier

Source: https://help.zapier.com/hc/en-us/articles/8496326446989

- Choose POST and payload type JSON, and add headers for a shared secret.
- Fill in the Data fields. **If Data is blank, every field from the previous step is sent**, which could leak customer details.
- A double underscore nests a field: `item__sku`.
- Limits: 5 MB per request, and rate limits apply.
- Paid plans can send from a fixed address.
- Plan: the page lists all four plans with no visible difference in the text version. Whether Free includes this step is not confirmed.
- To send one receipt per record, place the step inside any loop. Put it last on every path, because a receipt on one path says nothing about the others.
- The receipt proves the Zap reached that step. It does not prove the record is in the destination.

## Statuses that mean a record did not arrive

Classic Zaps, from https://help.zapier.com/hc/en-us/articles/20505304170637

| Status             | Meaning                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Filtered           | a filter said no and nothing after it ran. Not an error, so no alert. A renamed field looks exactly like this |
| On hold            | waiting for a fix. Trigger data is kept and can be replayed                                                   |
| Handled error      | a step failed and an error path ran instead. The Zap does not switch itself off                               |
| Safely halted      | stopped without counting as an error. Autoreplay skips these                                                  |
| Needs review       | waiting for a person                                                                                          |
| Delayed, Scheduled | not finished yet, so do not count as lost                                                                     |

Steps after a hold, delay or review also show as Filtered. Read the run's status first.

Causes of a hold: more than 100 new items at once (flood protection), a disconnected app, lost access to a connection, the task limit, a payment problem, a plan change, an app policy, or more than 100 steps. https://help.zapier.com/hc/en-us/articles/37454233721869

If the **trigger's** connection is lost, runs are not held. The Zap pauses, and nothing is recorded. Same page.

Next Gen statuses: Initialized, Running, Success, Failed, Canceled, Held. https://docs.zapier.com/zaps/review-the-run-history-of-a-zap.md

## Replay

- Replay errored steps, or the whole run. The whole-run option repeats every step, including those that worked, using the current published Zap. https://help.zapier.com/hc/en-us/articles/8496241726989
- On the Free plan, only errored runs can be replayed by hand. Same page.
- No public call to replay a Classic Zap run was found. Nonefell should list which runs to replay, or write the missing records to the destination itself.

## Limits that lose events

- Instant triggers answer 429 above 20,000 requests in 5 minutes per user. A sender that does not retry loses those events. https://help.zapier.com/hc/en-us/articles/8496181445261
