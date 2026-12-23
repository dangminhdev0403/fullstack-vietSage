# ADR 005 · VietRadar local service boundary

Status — accepted for the local pilot. VPS release and provider handover remain pending.

## Decision

Run VietRadar independently in the same repository. It owns the vietsage_radar database and its migrations on the existing PostgreSQL instance. A separate non-superuser login connects only to this application database in the service. The guest system retains its current deployment, database and notification credentials. No shared lead writes or distributed transactions.

## Why separate this process

The existing pilot receives one update per request using a Zalo long poll of up to 25 seconds. The bulk import operates with a monthly byte limit across two public datasets, while sales reads must remain available during a failed import. These workers need independent timeouts, a single delivery owner, separate secrets, and a durable record of uncertain sends. The previous reader in the core requires a prepared manifest and a date per lead. Full inventory must preserve hotels without a known GERS date. The local test exercises an interrupted import, competing reservations, replayed messages and an uncertain send without changing any GuestOS tables.

The integration uses an internal read-only HTTP v1 interface. Group membership and destination checks govern bot commands. Bot actors are pseudonymous and scoped by provider. This does not grant access to PMS users or synchronize identities between providers. Before a public release, agree on sales operator authorization, ownership of alerts, provider cutover and backup retention. The older core sales dashboard has a different contract and is outside this local switch.

## Consequences

A common PostgreSQL outage still affects both databases. The runtime holds a single advisory lease and the sender records the intended destination before delivery. Ambiguous deliveries require review. The external Apps Script does not participate in these locks. Stop it before enabling the server bot. The [operating procedure](../market-growth/vietradar-service.md) covers data publication, explicit opt-in and rollback.
