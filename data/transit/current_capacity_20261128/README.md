# Current provider-reported seat and crowding snapshots

Collected 2026-11-28 07:18:51 through 07:21:45 KST, using the keyless public GBIS stationArrivals endpoint. These are provider-reported values received during collection, not independent field measurements, passenger counts, a live queue observation, or a future boarding guarantee. queryTime is the provider response-generation/query time; the underlying card-terminal/device observation time is not supplied here.

## Results

40 HTTP queries at 24 stations returned HTTP 200 and provider resultCode 0. Sixteen stations were queried twice with at least 60 seconds between requests. The cap is exhausted; no further requests were made.

The planned scope is 14 seated route IDs (type11) plus H404 (type13), with 29 route/station points across both directions where district stops are available. H404's three major points are station233000297 (terminal), station233000614 (catalog sequence28) and station233000615 (sequence95); the last two are outside the district flag in this catalog. Two reservation route IDs did not yield validated seats. This is a bounded purposive sample, not full service coverage.

`current_capacity.csv` contains 51 validated numeric seat candidate rows across 12 seated routes, and six current H404 crowding candidate rows. Rows are candidate snapshots, not distinct buses or passengers; repeat queries may refer to the same vehicle. Vehicle IDs and plate numbers have been removed, so no unique-vehicle claim is possible.

`extra_non_target_capacity.csv` separately preserves other routes found at the sampled stations: 185 valid seat/crowding candidate rows, of which 46 have validated numeric seats. These routes are outside the planned route/station target set and are not added to the target success count.

## Validation rules

The API can return remainSeatCnt=0 for an ordinary city route that is outside numeric-seat provision, or for a blank second predicted candidate. `remaining_seats_raw` and `reported_remaining_seats` preserve the response's numeric zero. `remaining_seats` is populated only for a nonnegative integer, a seat-capable route type (11,12,14,16,17,21,22), and an actual nonnegative predicted arrival time. A valid zero would remain zero. No valid zero-seat candidate was encountered in this sample; 17 target raw zeros are retained with explicit applicability/candidate status rather than called full buses. -1, empty and missing values remain unknown.

Crowding categories require an actual predicted candidate and a supported ordinary-route type (13,15,23). H404's remainSeatCnt zeros are not treated as numeric-seat information. Crowding is a category, not a count.

Catalog stop sequence, provider stop sequence, turn sequence and destination name/ID preserve direction context. All target provider sequences match the target catalog sequences. Predictions describe approach to that stop; seats may change before arrival.

## Time and privacy

Local requested/received timestamps and provider queryTime are retained. Provider queryTime differed from the local receive clock by approximately -0.116 to -0.033 seconds in this sample. The HTTP Date header disagrees by about nine hours; it is preserved verbatim but is not used for freshness or measurement time. Matching query clocks do not prove the device data itself is equally recent.

All saved response files are sanitized derivatives. Plate numbers and vehicle IDs were removed recursively before writing. No authentication key was required, used or stored. Query logs include SHA256 of each sanitized response; an unsanitized vehicle-data archive was not written.

## Files and reproduction

- collect.py: bounded collector, target selection, sanitization and exports. To rebuild exports from the saved 40 queries without network calls, run `python data/transit/current_capacity_20261128/collect.py --round 1 --limit 0`.
- verify.py: independent source-hash, de-identification, seat-type/prediction, raw-to-CSV matching, direction and timing checks. Run `python data/transit/current_capacity_20261128/verify.py`.
- round*.sanitized.json and query_log.jsonl: sanitized provider responses and request provenance.
- targets.csv and target_query_coverage.csv: planned route/station points and actual per-query route matches.
- current_capacity.csv and extra_non_target_capacity.csv: clearly separated target and additional observations.
- verification.json, independent_verification.json and provenance.json: counts, source hashes, timing checks and limitations.

No actual waiting-queue observations were obtained by this collector. No historical seat observation was substituted for a current value.
