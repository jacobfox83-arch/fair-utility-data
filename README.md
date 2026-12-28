# FAIR Utility Data

Live content data for the FAIR utility comparison app.

Providers, pricing, regional references and sponsor content can change through GitHub Pages without rebuilding the Android app.

## How to save a change

Select **Edit** on the file, make the change and choose **Create a new branch** when saving. Open a pull request into main and wait for the GitHub Actions **build** check to pass. Update the branch if main has advanced. Merge the checked change, then confirm that **publish** and **live** succeed. You can do this as the sole owner. This applies to sponsor files as well as prices. The scheduled price checks and archives still run automatically.

## Sponsor banner for FAIR 1.0.3 and later

[Edit sponsor.json](https://github.com/jacobfox83-arch/fair-utility-data/edit/main/sponsor.json) on the main branch. This file is public. Keep passwords, keys, private customer data and agreements out of it.

1. To run a sponsor, replace the sample values below with approved copy and a real HTTPS link. Set `enabled` to `true` and propose a change. To return to Google banners, set `enabled` to `false` and commit. No provider, price or timestamp edits are needed.
2. Wait for GitHub Pages to finish publishing. Check the [published settings](https://jacobfox83-arch.github.io/fair-utility-data/sponsor.json), then reopen FAIR or return to it and view a matching region. The app also checks every ten minutes while open.
3. Check the label, copy and destination. Only the Visit button opens the website. The sponsor takes the place of the Google results banner. It does not change price rankings or the separate full-screen ad limits.

```json
{
  "enabled": true,
  "name": "Example Energy",
  "message": "Explore our home power plans.",
  "url": "https://example.com/plans",
  "logo": "",
  "country": "NZ",
  "startsAt": "",
  "endsAt": ""
}
```

| Field | Accepted values |
| --- | --- |
| `name` and `message` | Plain text up to 32 and 64 characters respectively. Avoid line breaks, angle brackets and HTML. |
| `url` | Public HTTPS website for the sponsor. |
| `logo` | Optional filename in this repository root, such as `brand-1.png`. Use letters, numbers, hyphens or underscores with PNG, JPG, JPEG or WebP. A small square logo works best. Give new artwork a new filename. With no usable image, FAIR displays initials. |
| `country` | Leave blank for all markets or use one of `NZ`, `AU`, `UK`, `US`, `CA`. FAIR checks the chosen country in the app. |
| `startsAt` and `endsAt` | Optional UTC times such as `2027-04-01T00:00:00Z`. Leave blank for immediate start or no fixed end. The end time is exclusive. |

When the sponsor is off, outside its time or country, unavailable or invalid, FAIR returns the slot to Google. AdMob still requires consent eligibility and available inventory. If neither ad can be shown the results get the space back.

## Publish prices and coverage

FAIR 1.0.4 and later read [fair-data-v2.json](https://jacobfox83-arch.github.io/fair-utility-data/fair-data-v2.json). [Edit the current file](https://github.com/jacobfox83-arch/fair-utility-data/edit/main/fair-data-v2.json) on main. Leave the original `fair-data.json` in place for compatibility. Older installs display modelled prices and need an app update to use the new feed.

1. Keep `schemaVersion` at 2. Advance `updatedAt` to the time of publication in UTC. Keep an entry for every utility in each region, with local eligibility in the tagline. Label bottled LPG clearly.
2. For a provider with published prices, link to the exact HTTPS tariff in `source`. Use ISO calendar dates for `checkedAt` and `reviewBy`. Choose the earlier of the rate end date and the next planned check. Optional `startsAt` delays display. Review dates are inclusive. The app falls back to a quote outside that window, even offline. Recheck each plan before extending dates.
3. Use positive `monthlyPrice` for internet and mobile recurring fees. For metered plans, set `dailyCharge`, `monthlyFee`, `unitRate` and `unit` in the local currency and unit. Set unused fixed charges to zero. The app calculates 30 days of daily fees plus monthly fees and usage. Describe eligibility, taxes and exclusions in `tagline` and `features`. An optional positive `maxUsage` limits the estimate.
4. For address-specific or unconfirmed prices, retain the provider website and a single plan with `quoteOnly` set to true, a name and a list of features. Omit prices, source and date fields. Omit ratings, price histories and duplicate service totals for all providers.
5. Store public reference figures under `benchmarks` with the location, utility, source and applicable dates. Each region and utility can have one active reference at a time. These figures only appear in the separate budgeting calculator.
6. Validate before publishing with `npm run validate:live -- --file PATH` from the app project, then merge the checked pull request into main and check the published feed with `npm run validate:live` after Pages deploys.

## Recover an automatic price update

1. Pick a verified [price-history commit](https://github.com/jacobfox83-arch/fair-utility-data/commits/price-history/) from before the problem. The editable directory must still match the version used by that archive. The live directory and state must be readable. To correct a manual edit, fix the editable data on main and advance its timestamp instead.
2. Open [FAIR pricing checks](https://github.com/jacobfox83-arch/fair-utility-data/actions/workflows/check-prices.yml), choose **Run workflow** on main, and put the full 40-character lowercase commit ID into `recover_sha` only. A successful recovery issues a newer timestamp so installed apps accept the replacement. It keeps original rate deadlines. Incompatible snapshots and losses of current price coverage block publication.
3. Check the live job and [price status](https://jacobfox83-arch.github.io/fair-utility-data/status.html). Supplier changes stay paused until resumed. Sponsor and privacy edits can still publish. A hold cannot keep expired rates on screen.
4. Fix the supplier issue and run the workflow again with the same archive ID in `resume_sha` only. Confirm the live job succeeds and the hold clears. Leave both fields empty for a normal run.

Every build checks the installed Android format, seller record, policy and sponsor settings. Only the selected sponsor logo is copied. Live verification checks these files after publication.

The app refreshes on launch, reconnection, returning to the app and every ten minutes while visible. If the feed is unavailable, older than the saved version or fails validation, FAIR keeps the last usable copy.

### Scheduling published changes in FAIR 1.0.6

Add a `nextRates` array to a priced provider. Each entry needs `startsAt`, `checkedAt`, `reviewBy`, `source`, `tagline` and a complete `plans` array. Use the same plan format as the existing listing. Sort entries by start date. Each must begin after the previous inclusive review date. Leave a gap where prices are unknown. The app uses the device’s local date even when offline. For an example see Solstice Energy. Older FAIR 1.0.4 and 1.0.5 clients use only the main prices. When a new period starts you can move those six fields to the provider, remove the promoted entry and delete `nextRates` if empty.

For water providers that round each service separately, a plan may include `billItems` with a name, unit rate (`unitRate`) and monthly fee (`monthlyFee`) for each service. The items must add up to the combined fees and rates, with zero daily charge. Calgary has an example.

### Complex tariffs in FAIR 1.0.7

Keep a single quote-only plan for older installs and put the complete priced offer inside `detailedRates`. Include `source`, `checkedAt`, `reviewBy`, `tagline` and `plans`. You may specify `startsAt`. Use either this format, a dated change in `nextRates` or a meter schedule per listing.

- For stepped usage fees, set the initial `unitRate` and add a `bands` array. Each item has a strictly increasing positive `above` threshold in monthly units and a positive `unitRate` on consumption above that threshold. Use 30 days to calculate monthly thresholds for daily allowances. See Hydro-Québec and SA Water.
- For a minimum bill use `dailyMinimum` in local currency. The calculated total is at least 30 times that amount. See NYC Water Board.
- A fixed unmetered water plan uses a positive `monthlyPrice`. Name the relevant property class and describe how the monthly amount is calculated. See Scottish Water.

The app stops displaying expired prices when the local review date ends. New provider prices still need to be verified and added to the feed. A general percentage increase is insufficient to establish revised usage and service charges.

## Keeping prices available

Every refresh downloads the complete directory. Phones can skip months of updates and do not need to receive each intermediate version. The publisher retries incomplete Pages deployments and keeps a verified result for each unchanged input. A failed source check leaves its prior terms in place up to the original review deadline.

The [public verification log](https://jacobfox83-arch.github.io/fair-utility-data/rate-state.json) tracks the latest direct checks separately from the date on each offer. A temporary outage with a verified price from the past week and more than 14 days remaining creates a warning and a retry the following day. Missing prices, inconsistent terms, failures near expiry and widespread outages require immediate review. Supplier requests stop after 15 minutes to allow other verified rates to publish. No failed check extends a price.

The [price status page](https://jacobfox83-arch.github.io/fair-utility-data/status.html) shows successful checks, retries, upcoming reviews and coverage problems. It warns if the last supplier run is over 48 hours old. New problems, changes in severity and unresolved issues after seven days trigger a separate **Price review reminder** job. The **live** job checks the actual download, coverage and status page independently. Deployment and integrity failures still fail immediately.

Daily and manual runs check the supplier list. A push to main retries previous failures alongside the normal update. It keeps successful results for unchanged inputs. The EIA provider and reference downloads run in sequence. On a local checkout, run `node scripts/build-feed.mjs --retry` to reproduce a retry without publishing.

The daily source list covers 232 listings across all five services. The [UK updater](scripts/octopus.mjs) checks E.ON Next and Octopus Direct Debit prices each quarter, including clock changes. The [fixed energy checks](scripts/uk-fixed.mjs) require both fuels, correct regional charges and matching annual totals for OVO and Scottish Power. [Promotion dates](scripts/providers.json) allow temporary plans to end without removing standard plans.

The [NZ check](scripts/nz-samples.mjs) compares 88 annual household examples across 14 networks against Selectra. The [US reference checks](scripts/us-references.mjs) reconcile 51 residential electricity averages every six days and 51 annual gas averages every 28 days, sooner near expiry. These run independently of the provider checks. The electricity reference preserves the published month. Gas figures require state prices and heat content from the same year.

A separate [annual data check](scripts/eia.py) reconciles 172 historical US electricity and gas examples against the underlying EIA files on manual refresh, monthly and as review dates approach. Only an exact match can renew the review window. Prices and the visible survey year remain untouched. The 2025 dataset requires a new review before September 2027.

After verifying the public download, a separate history job saves the exact feed, source fingerprints and a verification record to [price-history](https://github.com/jacobfox83-arch/fair-utility-data/tree/price-history) when data changes or a new month begins. Only that job has repository write access. Its code never writes to main. A missing verification record is a reason to investigate the workflow. [GitHub can pause schedules after 60 days without repository activity](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows).

The [publication workflow](https://github.com/jacobfox83-arch/fair-utility-data/actions/workflows/check-prices.yml) builds GitHub Pages on main changes, every day at 18:23 UTC and on the first of each month at 05:12 UTC. A manual run also checks suppliers. The build job has read access to the repository. Only the separate deployment job can publish the validated site. It cannot commit to main. Sponsor settings, the privacy page, app-ads.txt and legacy price file are copied unchanged.

The editable file on main supplies the listings and approved terms. The public file at the app URL can include newer rates. The build keeps earlier API results only when the input listing is unchanged. Each published feed has a matching rate-state.json. The source and published fingerprints prevent stale or partial reads. Use the published feed when updating the bundled copy for an app release.

- Daily runs check 110 [Australian regulator](https://www.aer.gov.au/energy-product-reference-data) plans, 22 Flexible Octopus regional tariffs and the residential charges published by [FortisBC](https://www.fortisbc.com/accounts/billing-rates/natural-gas-rates/residential-rates) and [Liberty New Brunswick](https://naturalgasnb.com/en/for-home/accounts-billing/gas-price-update/). They also check the standard monthly prices of three [Rocket Mobile](https://rocketmobile.co.nz/mobile-plans/unlimited-monthly/) plans and three 30-day [Skinny wireless broadband](https://www.skinny.co.nz/broadband/) plans. The updater accepts compatible prices only. A different tariff, changed discount or tier structure, unrecognized response or change over 20% requires review. In those cases it keeps the last verified terms until expiry and flags the run.
- The weekly [link audit](https://github.com/jacobfox83-arch/fair-utility-data/actions/workflows/supplier-sites.yml) checks home and tariff links across all five services, including quote-only listings. It reports unavailable pages for review. It never removes a provider based on a failed request.
- The app selects scheduled nextRates itself. The [approved changes](scripts/approved-rates.json) file handles stepped or fixed rates that cannot use nextRates. The workflow compares the original terms and applies a reviewed replacement on or after its effective day. Remove an obsolete replacement once the editable file contains its successor. The Ontario and Quebec gas examples for January use explicitly dated December numbers and still need new tariffs.
- Other suppliers require verified edits. A home page returning a successful response cannot establish whether a service is still available or priced correctly. Check current addresses and restrictions before changing a plan. A failed review warning after deployment should be investigated even when the public site is healthy.

Before pushing, run the app validator, then run these commands with Node 22 or newer.

```sh
node --test scripts/*.test.mjs
python3 scripts/eia_test.py
node scripts/build-feed.mjs
node scripts/check-prices.mjs --built --gate
node scripts/check-prices.mjs --built
```

The gate rejects a loss of an active priced card, a missing protected provider or a malformed rate. The separate daily report warns 14 days ahead and fails within three days of a projected coverage loss. A previously expired rate does not stop unrelated valid updates. After publication, run `node scripts/verify-site.mjs` and `node scripts/check-prices.mjs --built --published` to check the exact feed the app downloads.

Each row in [coverage.json](scripts/coverage.json) gives the minimum number of priced providers or household examples for electricity, gas, water, internet and mobile in that order. A quote or a reference inside the calculator does not count as a priced provider. Keep existing minimums when updating the feed and raise them as coverage grows. A date change alone does not verify a price.

[Provider checks](scripts/providers.json) also protect each named provider and its minimum number of priced cards in each region. Adding a different offer cannot mask the loss of an existing provider. For an intentional withdrawal or rename, verify the replacement and review both files in the same change.

The daily check flags losses of provider coverage three days in advance as failed runs. The [reference list](scripts/references.json) protects the calculator separately. Northern Territory gas requires a local LPG quote. [NI Water](https://www.niwater.com/media/ombchosc/pc28-chapter-6-funding-our-plan.pdf) explains why Northern Ireland households ordinarily receive no separate domestic bill. Inspect the run summary for other gaps and check the source before updating terms.

Most US drinking water examples use [WhatWaterCosts.org](https://whatwatercosts.org/data) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Each card links to its source. The amounts are fixed examples for 6,000 US gallons per month, approximately 22.7 cubic metres. FAIR abbreviates labels and adds the metric equivalent. These amounts apply to individual utility areas. Check for separate wastewater fees.

NZ council water charges cover the areas named on the cards. Annual charges are divided by 12. The NZ bottled gas calculator uses the [EECA LPG model](https://github.com/EECA-NZ/home-efficiency-calculator/blob/64474f55f646d3fabec533216142b1d4a76a989d/app/services/configuration/energy_costs_default.py#L92-L105). For the Christchurch example the [45 kg cylinder](https://www.elgas.co.nz/elgas-knowledge-hub/residential-lpg/how-long-does-45kg-gas-bottle-last/) is approximated as 2,205 MJ. Canadian gas comparisons approximate one gigajoule as [25.5 cubic metres](https://www.fortisbc.com/about-us/facilities-operations-and-energy-information/how-gas-is-measured). Use the local conversion printed on a bill for a precise figure. The [Québec City 2027 residential water and sewer charge](https://www.ville.quebec.qc.ca/apropos/profil-financier/taux-taxation.aspx/1000) changes to $398 per dwelling on 1 January. Update the fixed example when the new year starts.

For Australian electricity the main NSW, Victoria and Queensland choices show Ausgrid, CitiPower and Energex examples. The additional region choices separate Endeavour, Essential Energy, the other four Victorian networks and Ergon. The extra choices share the state's other service examples. Match the postcode and distributor on each card to the customer's bill. Gas networks have separate boundaries. WA and Tasmania have distinct eligibility rules for the displayed tariffs.

Each `aer` entry identifies the public plan, brand, example postcode and network. Match a current residential offer on [Energy Made Easy](https://www.energymadeeasy.gov.au/) or [Victorian Energy Compare](https://compare.energy.vic.gov.au/). Recheck terms and eligibility. Use the [rate calculations](scripts/au-prices.mjs) to apply GST, guaranteed bill discounts and gas blocks over 30 days. The daily check compares those charges to FAIR. Conditional credits, special meters and optional extras are excluded.

NZ household power examples live in `comparisonExtras.samples`. Retain the complete object when editing it. These are fixed annual comparisons for the stated city, network and consumption. The bottled LPG estimate spreads refill and rental costs over consumption. Keep it separate from piped gas.

US provider estimates show the year of the household average. They include fixed charges in the average and scale with usage. Check current tariffs separately. For [EIA-861](https://www.eia.gov/electricity/data/eia861/) use bundled residential revenue in dollars divided by sales in kWh. Multiply both the reported thousands of dollars and the reported MWh by 1,000 to convert. For [EIA-176](https://www.eia.gov/naturalgas/ngqs/) use residential sales revenue and volumes from line 10.1, excluding transport-only service. Convert dollars per Mcf to dollars per therm by dividing by the [state heat content](https://www.eia.gov/dnav/ng/ng_cons_heat_a_epg0_vgth_btucf_a.htm) in Btu per cubic foot divided by 100. Use the same conversion for [EIA state residential gas references](https://www.eia.gov/dnav/ng/ng_pri_sum_a_epg0_prs_dmcf_a.htm). Match utility IDs, service territories and years before updating.

UK Flexible Octopus uses the [regional product data](https://api.oegb-kraken.energy/v1/products/VAR-22-11-01/) for single-rate Direct Debit customers, converted from pence to pounds. Check regional codes and the dates of both standing and unit charges before updating.

## 28 December 2026 coverage review

The household comparison checks validate 129 electricity examples on 14 New Zealand networks. The source must still match the exact network, tariff, meter type, tax basis, usage and published components. For broadband-linked plans, verify eligibility with [2degrees](https://www.2degrees.nz/help/broadband-help/getting-started/help-with-power) and [Slingshot](https://www.slingshot.co.nz/power).

The previous US assistance plan imports covered every state. The Xfinity state filter follows its [local directory](https://www.xfinity.com/local/). The [Spectrum coverage list](https://www.technowifi.com/internet-coverage-map/) is checked against [Charter’s footprint](https://corporate.charter.com/about-charter). These are coarse filters. Customers still need an eligible address. The migration applies only to the previous all-state feed digest. Changes to any other protected price still fail publication.

The [Canada checks](scripts/canada.mjs) verify limited-time Freedom offers, Encor electricity and gas, and Eastward gas. The [US water checks](scripts/us-water.mjs) verify Honolulu, Madison and DC against utility tariff tables. Updated listings and sources waiting for review are rechecked on publication. Automatic renewals require a matching source. An unavailable source never extends the date.

If a supplier page is unavailable, [secondary checks](scripts/secondary.mjs) can corroborate existing amounts against Dodo’s published plan summary, the Christchurch rates resolution and the reviewed Whangārei assessment sheet. A matching secondary reference is recorded in rate-state.json. The check cannot change amounts, extend deadlines or override a conflicting supplier price.
