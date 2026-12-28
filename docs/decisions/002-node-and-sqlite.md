# 2. One Node process and SQLite, not Cloudflare

Accepted, 28 December 2026.

Cloudflare's free plan allows 100,000 written rows a day for the whole account, and 10 ms of processor time per request. One busy flow writes several times that, and reading a large n8n run takes longer than 10 ms. Many n8n servers are also on a private network that Cloudflare can't reach.

Nonefell runs as one Node process next to n8n, with the SQLite that is built into Node. Nothing else has to be installed. The public pages are static and can be hosted anywhere.

The cost: someone has to run a process. There is no second copy that takes over when it stops, so something outside has to notice.
