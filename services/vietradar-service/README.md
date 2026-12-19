# VietRadar

## Excel in the paired groups

On Zalo mention @Bot Vietsage before each command. On Telegram use the slash command directly.

- `/hoian` exports the latest available month. `/hoian t11` includes every monthly snapshot from November through the latest month in the latest release year. `/hoian t11-t11` selects only November.
- `/all t11` combines all six markets. Replace `all` with `hanoi`, `hochiminh`, `danang`, `hoian`, `sapa` or `phuquoc`. Add `50p` to keep known room counts of at least 50.
- `/moi` and `/hoian 2` still show screened leads in chat. Excel uses one filterable property table. It excludes confirmed duplicates after merging IDs, retains unclassified and uncertain records and omits internal sales fields.

The bot pins release IDs at request time, rejects missing months and flags pilot samples. It keeps the latest row per Overture ID, filling missing contact fields and room counts from earlier selected snapshots. The date range applies to snapshots, independently of GERS first_seen.

The service generates files inside the container and uploads directly using sendFile on Zalo and sendDocument on Telegram. Check the group before retrying any delivery in REVIEW. No public download endpoint or BigQuery job is required.

Local server for the six VietSage sales markets. Requires the existing PostgreSQL instance. See [service operations and cutover](../../docs/market-growth/vietradar-service.md) and [ADR 005](../../docs/adr/ADR-005-vietradar-local.md).

Run from the root of this checkout.

```powershell
node services/vietradar-service/scripts/preview.mjs "thống kê"
node services/vietradar-service/scripts/preview.mjs "TP.HCM trên 100 phòng"
node services/vietradar-service/scripts/preview.mjs "VR001"
node services/vietradar-service/scripts/preview.mjs --status
```

The preview uses only the local read API. It cannot send messages, update assignments, or submit jobs.

### Overture and GERS

The Docker image includes Python and DuckDB. The default source is `staged`. The service checks STAC before requesting credentials. If the snapshot is already loaded the probe prints `null`. For a new release, the service reads official Places, the changelog and GERS and sends IDs, coordinates, category, added flags and verified dates to BigQuery US as named parameters. The dry run must estimate zero bytes. The service rejects table scans, unexpected bytes billed and any disagreement on IDs, markets or dates. Contacts stay local. No persistent BigQuery staging table is needed.

For automated runs, provide a read-only service-account JSON file via a secret mount and set `VIETRADAR_BQ_CREDENTIALS_FILE` to the path inside the container. Browser sign-in is separate. With no credentials the staged worker stops before downloading a new snapshot. A staged dry run on a new version still downloads source data and submits a BigQuery dry run. Use `VIETRADAR_SOURCE=overture` only for an explicit local-only run or `VIETRADAR_SOURCE=bigquery` for the separate metered public-table and OSM flow. A sync scans six markets and looks up the added IDs in GERS. It publishes only after all candidate IDs are accounted for. Missing fields stay blank. The first recorded date describes the ID, not the opening date of the business.

Run from this service directory with the local provider flags disabled.

```powershell
docker compose -f compose.local.yml exec -T radar node src/main.mjs dry-run
docker compose -f compose.local.yml exec -T -e VIETRADAR_SYNC_ENABLED=true -e VIETRADAR_SOURCE=staged radar node src/main.mjs sync
docker compose -f compose.local.yml exec -T radar node scripts/check-bots.mjs
uv run --no-project --with-requirements requirements.txt python -B -m unittest discover -s test -p "test_*.py"
```

The one-shot command sets the sync flag for that process alone. Scheduling stays off unless the server starts with the flag enabled. The bot check simulates both transports locally in a read-only database transaction. It expects at least one verified new record.

### Sales screening

Run `node src/main.mjs migrate` with the dedicated local Radar environment before upgrading. A new Overture snapshot uses country geometry from the same release. The staged query compares local equality tokens for the same market. It checks each decision against the service before publication. A normalized name plus matching phone or specific numbered address identifies a likely duplicate. Prefer existing catalog entries, then land, completeness and ID. Weaker matches and coastal coordinates need review. The monthly command and authenticated `/v1/sales.csv?scope=qualified` return KEEP only. The unfiltered export retains every row. No decision establishes an opening date.

For manual summaries use `node scripts/send-digest.mjs telegram preview` or `node scripts/send-digest.mjs zalo preview` with server and provider environment files loaded. The separate sender accepts the existing Telegram token only when VIETRADAR_USE_BRIDGE_SENDER=true. Use the migrated supergroup ID. This mode never polls, registers webhooks or changes other bot consumers. The send option requires an explicit delivery request. A delivery already recorded for the destination and release blocks resends. Verify an ambiguous delivery before taking any further action.
