# FAIR Utility Data

Live content data for the FAIR utility comparison app.

The app reads `fair-data.json` from GitHub Pages so provider, region, and pricing information can be updated without rebuilding the Android app.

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

## Update Workflow

1. Edit `fair-data.json`.
2. Keep valid JSON and preserve the top-level keys:

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-06-22T00:00:00.000Z",
  "countries": {},
  "providers": {}
}
```

3. Commit and push the change.
4. GitHub Pages publishes the updated file.

Live URL:

```text
https://jacobfox83-arch.github.io/fair-utility-data/fair-data.json
```
