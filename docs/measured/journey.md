# The whole way with a real n8n

Printed by `node lab/journey.ts` with n8n 2.49.9 on this computer. The shop, the ledger and the mail log are stand-ins.

```text
1. Thirty orders go through a healthy flow in a real n8n
2. Nonefell is connected
  yes: the flow is listed by its name
3. The drafted promise: Every order makes one invoice and one email within a minute, with the same total and name.
   Steps found for each destination: ["Make invoice","Send email"]
  yes: all thirty landed and nothing is reported
4. Someone edits the condition in n8n: “email” becomes “mail”
  yes: n8n calls all six runs a success
5. Found: 6 orders didn't arrive. They stopped at “Has email”. The condition didn't match, so the flow quietly ended for them.
  yes: exactly the six lost orders are named
  yes: the step is named
  yes: the change that caused it is named
   In “Has email”, the field the condition looks at changed: ={{ $json.body.email }} → ={{ $json.body.mail }}
6. The rehearsal rebuilt 12 of 12 and 12 of 12 past ones exactly
  yes: both missing things can be made for all six
  yes: the rehearsal itself sent nothing
  yes: 36 invoices for 36 orders, none twice
  yes: 36 mails for 36 orders, none twice
  yes: every email carries the number of its own invoice
  yes: everything has landed and the incident closed by itself
```
