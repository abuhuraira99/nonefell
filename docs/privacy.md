# What Nonefell keeps about people

The records it follows contain your customers' names and emails. To know whether two values are equal, it doesn't need to know what they are.

## Prints

Each value is turned into a print: HMAC-SHA-256 with a secret key, cut to 96 bits. Equal values have equal prints. The key is different for every client, so the same email address has a different print for each of them. The readable value is dropped before anything is written to disk.

Beside the print, one word is kept about what the value looked like: empty, text, number, or an expression that was sent by mistake.

Someone who steals both the database and the master key could test guesses, for example a list of known email addresses. Prints are not anonymous data. Keep the master key somewhere else than the backups.

## When values are read

- **While drafting the promise.** Rows are held in memory and dropped.
- **While rehearsing or sending.** The record is read again at its start, or from the run in n8n.
- **When someone presses "Show values" on a record.** That look is written in the journal with the person's name.

## What you can choose to keep

A promise like "with the same total" works on prints. To read "7 of 7 came from the new checkout form" you have to allow that one field to be kept readable. Nonefell suggests fields with few different values and never suggests names, emails, phones or addresses.

## How long

Records are forgotten after 60 days (`KEEP_DAYS`). Daily totals and the journal stay. Removing a client deletes its database file and the salt behind its keys.

## Secrets

Keys for other services are encrypted with AES-256-GCM and never sent back to the browser. Error messages from other services often quote the customer or the key, so Nonefell writes down only the kind of error and the host. Webhook headers are never read, because passwords travel in them.

## Clients

Each client has its own database file. A query can't reach another client's rows, because they aren't in the file it is asking.

A test searches the database files and the error output for the names, emails and order numbers of 200 invented customers after a full journey, and expects none.
