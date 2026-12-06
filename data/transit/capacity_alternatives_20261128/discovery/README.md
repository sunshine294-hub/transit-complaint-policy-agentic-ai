# Public historical-arrival UI density interpretation

The initial read of the station page was insufficient. A later direct download of https://m.gbis.go.kr/pastArrival/ and its directly linked app page and shared 3038 chunk resolves the missing historical UI call chain. All four saved downloads returned HTTP 200. Their URLs, byte counts and SHA256 hashes are in pastArrival_download_manifest.json.

The minified JavaScript files each have source line 1. density_public_past_ui_codebook.json records exact character offsets and snippets to make the evidence locatable.

Confirmed chain: the historical page query fetches /api/pastArrival, extracts response.msgBody.pastArrivalList, groups its three query results into z, maps z[t].data while preserving each event via object spread, reads event.density, and passes that value into module3403.rJ. The shared module maps numeric codes 1=low crowding (Korean: yeoyu), 2=normal (botong), 3=crowded (honjap), 4=very crowded (maeu honjap). Code 0 has an empty label; it does not establish an empty vehicle.

The CSV/JSON codebooks describe the public historical-arrival UI as downloaded on 2026-11-28. They do not establish exact passenger counts, queue size, remaining seats, seat guarantees, or the version history of every previously archived response. The original density raw-event and raw-distribution CSVs remain untouched.

Files: density_public_past_ui_codebook.csv and .json, density_public_past_ui_verification.json, source HTML/JS, and download manifest. The earlier frontend_density_review.json is retained with a superseded status to distinguish the preliminary finding from the confirmed call chain.

H404 labeled distribution: h404_density_public_ui_distribution.csv preserves day/hour/code event counts and adds only this public UI label. All 6,291 source density values were verified as integer JSON values, so module3403.rJ strict numeric membership applies. The independent code/color validation uses Number conversion, while rJ receives the original value; numeric strings are not assumed to receive a label. H404 route type 13 enters the density branch. The labeled distribution totals exactly match every row of the untouched raw distribution.

Reproduce derived artifacts: run `python data/transit/capacity_alternatives_20261128/discovery/build_density_ui.py` then `python data/transit/capacity_alternatives_20261128/discovery/verify_density_ui.py`. The builder reads saved source files, requires the call-chain terms and matching source hashes, extracts code labels/colors, and regenerates only discovery codebook/distribution/verification artifacts. It does not modify raw-code CSVs.
