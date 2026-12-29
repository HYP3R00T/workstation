# The record of pi upgrades

What was taken from each new version of pi, what was passed over, and why, so that nothing is proposed twice. The routine is in [Upgrading pi](../develop/pi-upgrades.md).

## 1.8.0 to 1.11.0 (December 2026)

Upgraded on 2026-12-22. An older pi cannot open the data afterwards.

- **Taken, the owner asked for them:** image models (`generate_image`), decision models (`decide`), and Claude Opus 5.6 and Sonnet 5.6 in the model picker, with GPT-6.3 Astra by the same rule.
- **Arrived by itself:** code mode's `api()` lookup and shorter description; a script that waits for the owner's answer stops using the machine meanwhile; paths with a leading `@` or unusual spaces work; retries when Claude 5.6 refuses a tool's schema.
- **Taken in the audit of the same day:** Stop gives the messages the agent had not read back to the message box; decision and image models show in Models & providers; an agent can list the models and name one for a decision, a picture or a worker; decisions can look at pictures and reach scripts as data; code mode is on in new conversations; Radius's model list is read from Radius.
- **Passed over:** Google AI Ultra sign-in (Google approves each app separately, and Workstation is not approved); Radius billing labels (the owner does not use Radius); pi's terminal interface and its extensions (Workstation has its own interface, and the owner turned extensions down). MCP was passed over then too; the owner asked for it on 2026-12-22, and it uses `pi-mcp`.

## Worth building when there is a use for it

- Deferred (batch) answers, at a lower price: only for work that may wait hours.
