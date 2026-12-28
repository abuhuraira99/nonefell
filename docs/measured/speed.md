# Speed

Measured with `node scripts/speed.ts 20000` on AMD Ryzen 5 PRO 4650U with Radeon Graphics, 16 GB of memory, Windows, Node 24.19.0. Other programs were running.

One flow, 20,000 records in one day, one destination, two compared fields. The day is played in rounds of one minute. Time spent waiting for a network isn't included.

|                                          |             |
| ---------------------------------------- | ----------: |
| One round of a minute, typical           |       50 ms |
| One round, slowest of 300                |      355 ms |
| The whole day                            |        14 s |
| Share of one processor core              |       0.02% |
| Database after the day                   |        4 MB |
| Answer for the page of that day, typical | 67 ms, 3 KB |
| Records planted as lost, and found       |       10, 1 |
| Healthy records called lost              |           0 |
