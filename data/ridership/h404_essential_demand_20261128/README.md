# H404 essential demand acquisition, 2026-11-28

## Acquired and reused

Three new H404 route-stop-hour onboard response matrices were obtained for requested dates 2026-11-15 (Sunday), 16 (Monday), and 17 (Tuesday). Each has 124 ordered points and 24 hourly columns, producing 8,928 newly available cells. The four canonical pre-existing onboard CSVs were checked to distinguish these from reused data. The existing 2026-11-14 Saturday matrix was re-queried as a positive control: all 2,976 values match the previously saved CSV. It is revalidation, not a new passenger-data acquisition.

The response table identifies H404 and ordered point names but does not repeat the requested date in its result header. Every exported row states `date_basis=requested_date_not_repeated_in_result_header`. These dates are based on saved request parameters. They are not an independently verified date field returned with each value. The 14/15/16/17 numerical matrices have four distinct value-only SHA256 hashes; this checks numerical changes, not merely changing session or HTML strings. Positive-control agreement and distinct matrices support request differentiation, while the missing response-date field remains a limitation.

The current public date selector allows dates through 2026-11-17. The verified request form returned explicit no-data responses for 18,19,20,21,25,26 November. No passenger rows or zeros were generated for these dates.

## Meaning and scope

The official IC0303/Z01709 metadata describes onboard passengers between stops, selectable by route, ordered stop and hour. It does not specify whether the hourly value is a sum, mean, maximum, or another aggregation of vehicles. The precise aggregation formula remains unverified. The values are therefore stored as provider-reported route-stop-hour onboard aggregates, not actual passengers on a specific trip, boarding or alighting events, unique riders, a queue length, or a seat/denied-boarding count.

Direction is derived from the matched GBIS ordered catalog and turnaround sequence61: sequences1-60 toward Suwon, sequence61 turnaround terminal, sequences62-124 toward Bio Valley. It is not a provider-supplied trip identifier. The STCIS zero-based sequences0-123 map to GBIS1-124. All point names match except sequence63, whose STCIS name says nonstopping while the GBIS name says via; this suffix difference is explicitly flagged. The catalog nonboarding flag for that point is0, so it is preserved as-is, and a separate provider-name nonboarding flag is1. The point must not be interpreted as a confirmed passenger boarding stop.

The output contains no inferred boarding/alighting counts, per-trip loads or OD. Existing route-hour totals and station-wide all-route boardings were not allocated to H404 points.

## What can now be examined

- Descriptive differences in published onboard values by requested Saturday/Sunday/Monday/Tuesday date, ordered point, direction and hour.
- Spatial/time concentration within each response matrix, retaining the unknown hourly aggregation formula.
- Descriptive comparison with GBIS point events from the same requested date. `same_date_demand_service_context.csv` contains 9,920 eligible04-23 hour context rows. It counts event rows, not distinct buses. Demand has the request-date limitation described above. The00-03 hour service-day alignment is unknown and corresponding event counts remain blank.

These are one-date examples for each weekday, not general weekday/weekend estimates. No service intervention or passenger before/after effect was measured. Actual passenger waiting-time reduction, denied-boarding reduction, per-trip occupancy, route-specific stop boarding/alighting, and person-level benefits remain unverified.

## Public granular alternatives checked

The two current official GITS pages were retrieved: passengersByRoute provides route-level usage, and routeByBusStop is a count of passing routes. The publicly listed STCIS route/stop tabs are route usage, route onboard, station usage, stopping-route count and congestion. They do not expose a route-specific stop boarding/alighting selector in the checked interface. IC0301/IC0302 metadata probes returned error pages and were not accepted as indicators or data.

The official API catalogues for RoutebyStopTripVolume (15142057) and StopbyRouteTripVolume (15142065) were inspected. Existing project evidence records twelve403 responses with the configured credential. No authorization changes, new applications or external inquiries were sent. These API descriptions are acquisition leads, not acquired H404 rows. No regional OD, another city's passenger example, or representative-month route total was counted as solving the H404 granular-demand gap.

## Request failure and correction

Initial requests with an expanded metadata-derived form returned HTTP200 but a1313-byte error/return page. The page did not contain passenger data or the explicit no-data table. Six such saved responses are excluded in `excluded_error_responses.csv`; HTTP200 alone is not data success. A replay of the previously verified minimal public form returned the expected124x24 positive control, and the same form produced the three new matrices. The individual parameter responsible for the expanded-form failure was not isolated.

## Reproduce and verify

1. Accepted public acquisition: `python -B data/ridership/h404_essential_demand_20261128/legacy_onboard_control.py --days 2026-11-15 2026-11-16 2026-11-17`.
2. Offline export: `python -B data/ridership/h404_essential_demand_20261128/build.py`.
3. Independent saved-source verification: `python -B data/ridership/h404_essential_demand_20261128/verify.py`.

`collect_public.py` preserves the initial discovery/bootstrap and failed expanded-form experiment; use legacy_onboard_control.py for accepted onboard acquisition. `discover_granular.py` reproduces the limited public granular-interface check. Requests are public read-only HTTP operations; no key or login was used.

## Main artifacts

- `new_h404_stop_hour_onboard_20261115_to_17.csv`:8,928 new cells.
- `h404_stop_hour_onboard_20261114_to_17.csv`:11,904 cells including the existing-date positive control.
- `same_date_demand_service_context.csv`:same requested date/point/hour descriptive context, without trip-passenger reconstruction.
- `query_coverage.csv`:published versus explicitly no-data dates.
- `stcis_h404_onboard_*.source.html`:accepted source tables/no-data responses; temporary session suffixes removed.
- `verified_form_request_log.jsonl`, `legacy_positive_control.json`, `source_manifest.json`:request conditions, response status and source hashes.
- `verification.json`, `independent_verification.json`:novelty, value-only hashes, every-cell source comparison, baseline match and unresolved limits.

Both offline build and independent verification pass. There are11,904 verified source-table cells,8,928 novel cells,2,976 reproduced baseline cells and8,350 source-reported zeros preserved. The exact formula, route-stop boarding/alighting and per-trip demand remain unavailable.

Official sources: https://www.stcis.go.kr/pivotIndi/wpsPivotIndicator.do?indiClss=IC03&indiSel=IC0303&siteGb=P ; https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/passengersByRoute.do ; https://gits.gg.go.kr/gtdb/web/trafficDb/publicTransport/routeByBusStop.do ; https://www.data.go.kr/data/15142057/openapi.do ; https://www.data.go.kr/data/15142065/openapi.do .
