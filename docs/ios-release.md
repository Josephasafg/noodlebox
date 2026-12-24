# Releasing the iPhone app

The app is the website's own build inside Capacitor. It goes to TestFlight,
which needs no public listing.

## Once, before the first build

App Store Connect → Apps → **+** → New App: platform iOS, name "noodlebox" (or
any name still free), bundle ID `com.josephasafg.noodlebox`, SKU anything. If the
bundle ID isn't listed, register it first under Certificates, Identifiers &
Profiles → Identifiers. It is fixed for good once a build is uploaded.

## Every release

1. Raise the build number past every build ever uploaded (the first is 1):
   ```bash
   npm run app:version -- 1.0.0 2
   ```
2. Build, sign and upload:
   ```bash
   npm run app:release:ios
   ```
   If the command line fights you, `npm run app:sync && npm run app:ios`, then
   Product → Archive → Distribute App → App Store Connect does the same.
3. Once Apple has processed it (10–30 min), App Store Connect → TestFlight → add
   it to an **internal** group. Internal testers need no review.

## What the app cannot do

Importing from chord sites and video links goes through the dev server, so
neither works here. The library is kept on the phone, separate from the one on
your computer. Everything else works offline: the guitar samples
(`public/sounds`) and the fonts are bundled.
