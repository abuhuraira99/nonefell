# Speed

Measured with `node scripts/speed.ts 100000` on AMD Ryzen 5 PRO 4650U with Radeon Graphics, 16 GB of memory, Windows, Node 24.19.0. Other programs were running.

One flow, 100,000 records in one day, one destination, two compared fields. The day is played in rounds of one minute. Time spent waiting for a network isn't included.

|                                          |               |
| ---------------------------------------- | ------------: |
| One round of a minute, typical           |        476 ms |
| One round, slowest of 1,446              |       1681 ms |
| The whole day                            |         789 s |
| Share of one processor core              |         0.91% |
| Database after the day                   |        107 MB |
| Answer for the page of that day, typical | 1696 ms, 5 KB |
| Records planted as lost, and found       |        41, 41 |
| Healthy records called lost              |             0 |
