# Hosting on Cloudflare's free plan

Read on 28 December 2026. Daily limits reset at 00:00 UTC.

## Workers

Source: https://developers.cloudflare.com/workers/platform/limits/

| Limit                     | Free                           |
| ------------------------- | ------------------------------ |
| Requests                  | 100,000 a day, then error 1027 |
| CPU time per request      | 10 ms                          |
| CPU time per Cron Trigger | 10 ms                          |
| Memory                    | 128 MB                         |
| Outside calls per request | 50                             |
| Cron Triggers             | 5 per account                  |
| Workers                   | 100                            |
| Cron run length           | 15 minutes of waiting time     |

Waiting on another service does not count as CPU time. Parsing a large n8n run does, and can pass 10 ms.

Cron runs in UTC. Changes take up to 15 minutes to spread, and runs can be missed meanwhile. https://developers.cloudflare.com/workers/configuration/cron-triggers/

## Durable Objects with SQLite

| Limit                      | Free                                                                                                 | Source                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Requests, including alarms | 100,000 a day                                                                                        | https://developers.cloudflare.com/durable-objects/platform/pricing/ |
| Duration                   | 13,000 GB-s a day                                                                                    | same                                                                |
| Rows read                  | 5 million a day                                                                                      | same                                                                |
| Rows written               | 100,000 a day. Each `setAlarm()` counts as one                                                       | same                                                                |
| Storage                    | 5 GB in total                                                                                        | same                                                                |
| Storage per object         | 1 GB on Free in the text. The table on the same page says 10 GB without naming a plan. Plan for 1 GB | https://developers.cloudflare.com/durable-objects/platform/limits/  |
| CPU per request            | 30 seconds by default, reset by each new request. No separate Free figure given                      | same                                                                |
| Row size                   | 8 MB                                                                                                 | same                                                                |

- Only the SQLite kind is available on Free.
- **If the account passes its daily row limit, its objects cannot start until the reset**, even for requests that touch no storage. https://developers.cloudflare.com/durable-objects/platform/pricing/
- One alarm per object at a time. An alarm runs at least once and is tried again up to 6 times, starting at 2 seconds. Make the handler safe to run twice. https://developers.cloudflare.com/durable-objects/api/alarms/

Written rows are the tight limit. At 100,000 a day, a record that costs 5 writes, indexes included, leaves room for about 20,000 records a day over all users. Heavy parsing belongs in a Durable Object, where the CPU limit is higher.

## D1

| Limit                   | Free                                        | Source                                                 |
| ----------------------- | ------------------------------------------- | ------------------------------------------------------ |
| Rows read, written      | 5 million, 100,000 a day. Then queries fail | https://developers.cloudflare.com/d1/platform/pricing/ |
| Storage                 | 5 GB in total, 500 MB per database          | https://developers.cloudflare.com/d1/platform/limits/  |
| Databases               | 10                                          | same                                                   |
| Queries per Worker call | 1,000. A batch counts as one                | same                                                   |
| Restore window          | 7 days                                      | same                                                   |

## Pages and static files

- Static file requests are free and unlimited. https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Pages: 500 builds a month, 20,000 files a site. https://developers.cloudflare.com/pages/platform/limits/
- Workers static files: 20,000 per version, 25 MiB each. https://developers.cloudflare.com/workers/platform/limits/

## Noticing that Nonefell itself has stopped

A watcher on the same account stops with the account. Use something outside.

| Service                 | Free                                                                           | Fit                                                                                                         | Source                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Healthchecks.io         | 20 checks, 100 log entries each. Business plan free for open source on request | **Best.** Nonefell pings after each full check. Silence sends an alert                                      | https://healthchecks.io/pricing/                                                                 |
| UptimeRobot             | 50 monitors, every 5 minutes. The page says personal and commercial use        | asks a health page if it is well. Whether heartbeats are in Free is not confirmed                           | https://uptimerobot.com/pricing/                                                                 |
| cron-job.org            | free, up to once a minute, with failure notices                                | can call the health page                                                                                    | https://cron-job.org/en/                                                                         |
| GitHub Actions schedule | shortest interval 5 minutes                                                    | **Weak alone.** Runs can be late or dropped, and stop after 60 days with no activity in a public repository | https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows |

Suggested: ping Healthchecks.io only after a check has finished and been saved. Add a health page that shows the age of the last finished check and fails when it is too old, and let UptimeRobot read it. The two cover different faults.
