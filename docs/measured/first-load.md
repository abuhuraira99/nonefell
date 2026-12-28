# First load on a slow line

Line of 1 Mbit/s with 150 ms delay, empty cache, processor slowed to half. 5 visits to each page, served from this computer, so the distance to a real server isn't in it.

| Page                               | Middle visit | Slowest visit | Sent   |
| ---------------------------------- | ------------ | ------------- | ------ |
| First page, until the button works | 2.1 s        | 2.5 s         | 104 KB |
| Weak spots                         | 1.5 s        | 1.7 s         | 66 KB  |
| How it works                       | 1.9 s        | 2.0 s         | 61 KB  |

Repeat it with `node scripts/first-load.ts`.
