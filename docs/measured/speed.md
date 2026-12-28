# Speed

Measured with `node scripts/speed.ts 100000` on AMD Ryzen 5 PRO 4650U with Radeon Graphics, 16 GB of memory, Windows, Node 24.19.0. Other programs were running.

One flow, 100,000 records in one day, one destination, two compared fields. The first 23 hours are filled in quickly. The last hour is played in rounds of one minute and timed, because the day is fullest then. Time spent waiting for a network isn't included.

|                                          |              |
| ---------------------------------------- | -----------: |
| One round of a minute, typical           |       653 ms |
| One round, slowest of 66                 |      1230 ms |
| Share of one processor core              |        1.09% |
| Database after the day                   |       112 MB |
| Answer for the page of that day, typical | 243 ms, 5 KB |
| Records planted as lost, and found       |       41, 41 |
| Healthy records called lost              |            0 |
