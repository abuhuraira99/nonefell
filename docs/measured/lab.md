# Real failures in a real n8n

Written by `node lab/tables.ts` from the scores beside it. Each case is a workflow in n8n 2.49.9 on one computer. It runs well for a while, then something breaks and every run still says success. The recordings are in `lab/fixtures` and `lab/sealed/fixtures`, so the scoring can be repeated without n8n.

## The score that counts

The 15 sealed failures were designed separately, by an author who had not seen the engine, and their answers stayed sealed. The engine was finished and committed first (`9fb21fc`), then scored once. The first column is that score. The second is the engine after its author had read the answers, and the third is the author's own 26 failures, which the engine was built on. Trust the first.

|                                                          | Sealed, first score | Sealed, after learning from it |  Own cases |
| -------------------------------------------------------- | ------------------: | -----------------------------: | ---------: |
| Failures                                                 |                  15 |                             15 |         26 |
| Noticed                                                  |                  14 |                             14 |         26 |
| Records found                                            |          315 of 347 |                     315 of 347 | 802 of 802 |
| Healthy records reported by mistake, while it was broken |                   0 |                              0 |          4 |
| False alarms while all was well                          |          0 in 1,425 |                     0 in 1,425 | 0 in 2,675 |
| Named the right step                                     |                  11 |                             13 |         26 |
| Named the right cause                                    |                   7 |                              9 |         26 |

Noticing works well. Naming the cause doesn't work well enough on failures it hasn't met: it was right for 7 of 15. In several others it named the right step and a cause that is close, such as "accepted and never delivered" where the service had said in its answer that it left some out. The key counts those as wrong, and so do we.

|     | What broke                                                                      |    Found | Step  | Cause | It said                |
| --- | ------------------------------------------------------------------------------- | -------: | ----- | ----- | ---------------------- |
| s01 | Item linking: every record in a call gets the first record’s customer           | 32 of 32 | right | right | wrong-field            |
| s02 | One of three destinations runs once per call instead of once per record         | 40 of 40 | right | wrong | accepted-not-delivered |
| s03 | A carrier shortens long addresses without saying so                             | 17 of 17 | right | wrong | wrong-field            |
| s04 | One slow record in a loop holds up everything behind it                         |  0 of 32 | wrong | wrong | nothing                |
| s05 | Opening hours are compared in the time zone of n8n, not of the shop             | 17 of 17 | right | right | filter-stops-them      |
| s06 | Runs take longer than the schedule, so the next one reads the same orders again | 40 of 40 | right | right | ran-twice              |
| s07 | A postcode turned into a number loses its leading zero                          | 17 of 17 | wrong | wrong | wrong-field            |
| s08 | A sign-in page comes back as a success, right after a harmless edit             | 17 of 17 | right | wrong | accepted-not-delivered |
| s09 | One call carries many records and the answer admits that some were left out     | 17 of 17 | right | wrong | accepted-not-delivered |
| s10 | Only higher IDs count as new, and a draft paid later has a lower one            | 14 of 14 | right | right | taken-for-repeat       |
| s11 | A join finds two partners and makes two rows                                    |   9 of 9 | right | right | made-twice             |
| s12 | Two lists are paired by position and one of them is a record short              | 32 of 32 | wrong | wrong | wrong-field            |
| s13 | Reading on from a position while old orders are archived skips the newest       | 16 of 16 | wrong | wrong | unknown                |
| s14 | Amounts are text, so 120.00 counts as less than 20.00                           | 17 of 17 | right | right | filter-stops-them      |
| s15 | Two troubles at once: free shipping counts as none, and a hidden sending limit  | 30 of 30 | right | right | accepted-not-delivered |

s04 was missed completely. Orders came 15 seconds late, and the promise it had drafted allows a minute. Someone who needs them within five seconds has to say so in the promise.

In the own cases, 4 records of one failure were really lost and are counted as mistakes, because the answer key was imprecise there.

## Beside the usual alarms

The same recordings, with three alarms people use today:

|                                                                |   Sealed |      Own |
| -------------------------------------------------------------- | -------: | -------: |
| Nonefell noticed                                               | 14 of 15 | 26 of 26 |
| n8n's own error workflow, which runs when an execution fails   |        0 |        0 |
| A "did it run?" ping                                           |        0 |        1 |
| A fixed volume limit: fewer than half the usual number of runs |        0 |        1 |

This comparison is unfair on purpose. Every case was chosen because the run says success, and an error workflow can't see that. Read it as "these alarms don't cover this kind of failure" and keep using them for the other kind.

## Where the others are better

- **A run that fails.** n8n's error workflow tells you within a second, with the stack trace. Nonefell waits until the promised time is over and looks a second time. Turn the error workflow on as well.
- **The whole server is down.** A ping service outside your network notices sooner, and it notices when Nonefell is down too. Nonefell can call such a service after each round.
- **Set-up.** A ping is one web request. Nonefell needs access to both ends.
- **Flows without a start and an end that can be read.** If nothing knows how many records there should have been, nothing can be compared.
