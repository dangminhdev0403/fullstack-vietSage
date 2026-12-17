# VietRadar

Local server for the six VietSage sales markets. Requires the existing PostgreSQL instance. See [service operations and cutover](../../docs/market-growth/vietradar-service.md) and [ADR 005](../../docs/adr/ADR-005-vietradar-local.md).

Run from the root of this checkout.

```powershell
node services/vietradar-service/scripts/preview.mjs "thống kê"
node services/vietradar-service/scripts/preview.mjs "TP.HCM trên 100 phòng"
node services/vietradar-service/scripts/preview.mjs "VR001"
node services/vietradar-service/scripts/preview.mjs --status
```

The preview uses only the local read API. It cannot send messages, update assignments, or submit jobs.
