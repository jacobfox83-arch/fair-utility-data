# FAIR Utility Data

Live content data for the FAIR utility comparison app.

Providers, pricing, regional references and sponsor content can change through GitHub Pages without rebuilding the Android app.

## Sponsor banner for FAIR 1.0.3 and later

[Edit sponsor.json](https://github.com/jacobfox83-arch/fair-utility-data/edit/main/sponsor.json) on the main branch. This file is public. Keep passwords, keys, private customer data and agreements out of it.

1. To run a sponsor, replace the sample values below with approved copy and a real HTTPS link. Set `enabled` to `true` and commit to `main`. To return to Google banners, set `enabled` to `false` and commit. No provider, price or timestamp edits are needed.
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
6. Validate before publishing with `npm run validate:live -- --file PATH` from the app project, then commit the reviewed file to main and check the published feed with `npm run validate:live` after Pages deploys. To roll back, republish known good data with a fresh timestamp.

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
