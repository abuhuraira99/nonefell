# Security

Please report a problem privately, through "Report a vulnerability" on the Security tab of the repository. Say what you did and what you could reach. You get an answer within a week.

## What matters most here

1. One client's data reached from another client's account, report link or address.
2. Something sent twice, or sent to a place nobody approved.
3. A key or a customer's data in a log, an error message or a report.

## What protects you

- Every client has a database file and keys of its own.
- Reading and writing use separate keys. Without a writing key nothing can be changed.
- Values are stored as keyed prints. See [docs/privacy.md](docs/privacy.md).
- Keys of other services are encrypted with AES-256-GCM and never sent back to the browser.
- Passwords are stored with scrypt. Sign-in is limited per address and per account.

## What you have to do

- Put HTTPS in front if other people reach it over a network. By default it listens on your own computer only.
- Keep the master key apart from the backups.
- Give the reading keys the smallest rights. The form names them.

Only the newest version gets fixes.
