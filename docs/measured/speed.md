# Speed

Measured with `node scripts/speed.ts 20000` on AMD Ryzen 5 PRO 4650U with Radeon Graphics, 16 GB of memory, Windows, Node 24.19.0. Other programs were running.

One flow, 20,000 records in one day, one destination, two compared fields. The day is played in rounds of one minute. Time spent waiting for a network isn't included.

|                                          |              |
| ---------------------------------------- | -----------: |
| One round of a minute, typical           |        60 ms |
| One round, slowest of 1,446              |       174 ms |
| The whole day                            |         89 s |
| Share of one processor core              |        0.10% |
| Database after the day                   |        22 MB |
| Answer for the page of that day, typical | 109 ms, 3 KB |
| Records planted as lost, and found       |       10, 10 |
| Healthy records called lost              |            0 |
