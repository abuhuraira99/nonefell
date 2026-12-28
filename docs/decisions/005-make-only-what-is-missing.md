# 5. Make the missing thing, don't run the flow again

Accepted, 28 December 2026.

Running the flow again repeats what already worked. n8n refuses to retry a run it counts as a success, and Make's replay sends everything through every module.

Nonefell reads from the workflow what a step would have sent, proves that by rebuilding past records exactly, and sends only what is missing.

The cost: steps whose result depends on code or on another service can't be rebuilt, and are refused.
