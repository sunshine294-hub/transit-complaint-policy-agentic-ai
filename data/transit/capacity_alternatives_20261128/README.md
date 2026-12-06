# Archived capacity evidence and station boarding intensity

Created 2026-11-28. These outputs reduce the historical evidence gap; they do not supply current seats, actual waiting queues, or boarding guarantees.

## Reproduce

From the project root run `python data/transit/capacity_alternatives_20261128/build.py`, then `python data/transit/capacity_alternatives_20261128/verify.py`.

## Archived remaining seats

`archived_remaining_seats.csv` contains 30,574 provider-reported historical seat events across 14 routes. Event date, clock hour, station, route/stop/run sequence, source archive and source line, collection timestamp and an anonymous vehicle group token are preserved. Vehicle IDs and plate numbers are excluded. The group token is only for linking records in this package.

`sanitized_source_events.jsonl` preserves the selected provider event fields with vehicle identifiers removed. It is a sanitized derivative, not a byte-identical original. `source_manifest.json` hashes the original on-disk archives and demand inputs. `query_coverage.csv` preserves provider result codes, event counts, missing-seat coverage and collection time. A no-records response does not establish no service or zero seats. `route_day_coverage.csv` totals only selected queries.

Duplicate query keys (service date, route, station, stop sequence) are excluded before extracting events. The district archives take precedence over the separate H404 archive. `selected_for_extraction=0` identifies reused queries. Exact duplicate events within the retained selection are excluded. This avoids treating revised snapshots as additional buses.

## H404 raw density

`h404_density_raw_events.csv` and `h404_density_raw_distribution.csv` preserve 6,291 historical H404 density codes. No meaning such as passenger count or a specific crowding category is assigned. The equivalence of historical `density` and real-time `crowded1/2` is unverified. No H404 numeric remaining seats are inferred from these codes.

## Waiting-queue alternatives

`station_demand_supply_source_snapshot.csv` is the exact 696-row demand/supply CSV snapshot used. It covers 12 stations and the recorded dates listed in verification.json: 2026-10-23 through 25, and available days from 2026-11-08 through 14. It is station-total boarding data for all routes, not H404-only demand. Supply comes from the existing same-date historical GBIS comparison. The verification checks the original STCIS HTML dates and published hourly values for the underlying legacy and additional inputs. No cross-year substitution or route-total allocation is performed.

`station_demand_intensity_scenarios.csv` preserves every source row, including incomplete supply coverage. It includes these separately labeled quantities:

- Hourly station-total observed boardings.
- Boardings per recorded departure, calculated only for a positive recorded-departure count. This is a descriptive ratio with an incomplete record denominator, not bus occupancy or demand per actual departure.
- A uniform served-boarding intensity scenario: hourly boardings / 4 for 15 minutes, or / 2 for 30 minutes. These are scenarios, not arrival rates or queues.
- Hourly boardings times the fraction of that hour overlapping an archived departure gap. The result assumes uniform served-boarding intensity within the hour. It does not extrapolate the hour's rate across the full multi-hour gap.

Observed boarding intensity differs from latent passenger arrivals: denied boardings, abandonment, transfers and residual queues are unmeasured. All `observed_queue_people` values remain blank. Unobserved supply, unknown date alignment and zero recorded departures do not yield an assumed zero queue or occupancy. 00-03 hour supply alignment remains unknown as in the source. Supply coverage statuses and catalog/queried/event-returning point counts are retained; even all points returning events do not prove complete capture. Multiple routes at a station are not necessarily substitutable for the same destination.

Practical use: identify hours with observed demand and long recorded service gaps for further inspection, and show how hypothetical exposure changes with a chosen interval. Do not use these outputs to certify a passenger can board, to declare an actual queue length, or to infer a current service failure.

## Verification

`verification.json` records extraction counts; `independent_verification.json` checks source hashes, original demand values/dates, null queue preservation, invalid/zero supply denominators and removed vehicle identifiers. The package makes no current API success claim.

## Metadata fallback correction

The separate H404 archive uses snake_case query metadata and stores routeId in the recorded request URL. The extractor now resolves camelCase, snake_case and URL parameters, rejects conflicting values, and requires every selected query/event to have a date, route, station and sequence. It also compares event infotm and route/station/sequence against the resolved query key. The earlier 3,519 density count omitted valid H404 queries and is superseded by 6,291. There are 112 actual duplicate queries across the retained archives; all 24,401 coverage rows now have assigned keys. Missing fetched_at timestamps remain blank; provider queryTime is preserved separately and is not relabeled as event time.

## Subsequent public historical UI codebook evidence

The later discovery/density_public_past_ui_codebook.json and .csv resolve the public historical UI call chain: /api/pastArrival response events retain density and the renderer passes it to module3403.rJ. This supports the downloaded public historical UI category labels only. Earlier raw-code outputs and their unverified annotations are preserved as the original extraction layer. No passenger-count conversion is provided. See discovery/README.md for scope and source hashes.
