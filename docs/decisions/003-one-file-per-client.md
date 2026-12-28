# 3. One database file per client

Accepted, 28 December 2026.

With one shared database, a single query that forgets its filter shows one client's records to another. With a file per client that can't happen. Removing a client is deleting a file.

The cost: questions across all clients need to open every file. There is one such page, the list of clients, and it is fast enough with a hundred.
