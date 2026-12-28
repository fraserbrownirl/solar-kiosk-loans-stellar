# Synthetic multi-kiosk VRM demo

This stack runs three independent synthetic installations. Each has a Venus simulator and a VRM logger with a persistent portal identity. The data is simulated and must remain clearly labelled and separate from the real Victron deployment and its evidence.

## Start the simulators

```sh
npm run simulation:up
npm run simulation:ids
```

The ID command prints three rows: kiosk name, logger container, and the VRM portal ID to register. Each logger has a pinned MAC address that preserves its portal identity across restarts. Named Docker volumes preserve its backlog and settings.

| Kiosk | Simulation profile | Local app | D-Bus | MQTT | WebSocket |
| --- | --- | --- | --- | --- | --- |
| Nakuru | `z` | <http://localhost:8080> | 3000 | 1883 | 9001 |
| Kogelo | `q` | <http://localhost:8081> | 3002 | 1884 | 9002 |
| Mto wa Mbu | `bct` | <http://localhost:8082> | 3003 | 1885 | 9003 |

Debug ports bind to `127.0.0.1` only. The loggers communicate with their simulators over the private Compose network and publish to Victron's logging service.

## Register the installations

1. Create or use a dedicated free VRM account.
2. For each row from `npm run simulation:ids`, choose **Add installation**, select a GX device, and enter that logger's portal ID.
3. Name and locate the installations as the corresponding kiosk.
4. Check the logger output for a successful post:

   ```sh
   docker logs --tail=40 vrm-nakuru
   ```

Register the ID printed by the **logger**, not the simulator's separate unique ID.

## Current registered sites

| Kiosk | VRM site ID | Logger portal ID | Public dashboard |
| --- | --- | --- | --- |
| Nakuru | `1089342` | `02424c554101` | [Open](https://vrm.victronenergy.com/installation/1089342/share/eeaab52f) |
| Kogelo | `1089340` | `02424c554102` | [Open](https://vrm.victronenergy.com/installation/1089340/share/0223d35e) |
| Mto wa Mbu | `1089341` | `02424c554103` | [Open](https://vrm.victronenergy.com/installation/1089341/share/65344d92) |

The numeric site IDs and the share links are public. Share is on in VRM for all three, without a password and with the exact location hidden. The coordinates lenders see come from the loan details, not from the share. The access token is secret and is not stored in the repository.

## Connect Light Up Africa

Create a personal access token in VRM under **Preferences → Integrations → Access tokens**. Put it in `.env.testnet.local` through your secret-handling process:

```dotenv
VRM_MODE=production
VRM_DATA_SOURCE=simulation
VRM_ACCESS_TOKEN=replace_with_secret
VRM_DEMO_SITES=replace_with_registered_site_ids
```

`VRM_DEMO_SITES` is a comma-separated list of the numeric VRM installation IDs for Nakuru, Kogelo, and Mto wa Mbu, in that order. The production token reader works with synthetic installations because the telemetry arrives through the real VRM API. Do not enable this configuration for mainnet.

After the token and site IDs are configured, backfill the synthetic histories and verify all three API connections:

```sh
npm run simulation:backfill
npm run simulation:verify
```

The backfill writes timestamped 15-minute energy deltas in four-day chunks. Run it once per site: running it again over the same days adds the energy a second time. To reproduce the verified 21-day histories used by the current demo, run `npm run simulation:backfill -- 21`.

Run each complete lifecycle with its explicit simulation label:

```sh
E2E_DATA_SOURCE=simulation E2E_VRM_SITE_ID=1089342 E2E_RATE_PER_KWH=0.1 npm run e2e
E2E_DATA_SOURCE=simulation E2E_VRM_SITE_ID=1089340 E2E_RATE_PER_KWH=0.1 npm run e2e
E2E_DATA_SOURCE=simulation E2E_VRM_SITE_ID=1089341 E2E_RATE_PER_KWH=0.1 npm run e2e
```

The reporter reads these sites through their public share links, so this needs no Victron account. The current verified loans are Nakuru `#15`, Mto wa Mbu `#16`, and Kogelo `#17`. Each has a 10% return, 14 reports, 55,000,000 paid base units, and 55,000,000 claimed base units. Existing loans remain `vrm`. The `data_source` value is stored with each new loan and displayed as **Synthetic demo** in the marketplace and loan pages.

## Stop or reset

```sh
npm run simulation:down
```

The `simulation:down` command preserves the logger identities and data. `docker compose -f simulation/docker-compose.yml down -v` deletes their backlog and settings. Portal IDs remain pinned unless the logger MAC addresses change.

## Image provenance

The simulator is `victronenergy/venus-docker`. The logger is the older, unofficial `iuri/venus-vrmlogger` image. Both are pinned by digest in `docker-compose.yml`. Review and maintain the logger before using this outside a synthetic demo.
