# Dog watch
Checks rescue shelters' adoptable dogs every 30 minutes and pushes new dogs to ntfy (topic in the `NTFY_TOPIC` secret).
The checks are triggered by a cron-job.org job that calls the workflow's `workflow_dispatch` endpoint.
A daily "still watching" check-in is sent at 9 AM Central (GitHub's own schedule).
New dogs are logged in `new_dogs.log`.

## Choosing which dogs alert you
Use the app's alert page (`#alerts`): sign in with the owner passcode, pick, and save. Each run copies the saved list to `wanted.txt` (one alert per line), which is used if the service can't be reached. Every word on a line has to fit, so `female husky puppy` is narrower than `husky`. Besides breeds you can use `male`, `female`, `puppy`, `adult` and `senior`. The app's "Alert me about these" button turns the filters in use into a line with exact parts, such as `husky sex:female age:0-12 health:ok shelter:border-tails` (age is in months; health is `ok`, `care`, `serious` or `none`). Those parts only match what the listing states, as the filters do. When the list changes, you get one alert with the dogs that already match. An empty list alerts for every new dog. Tapping an alert opens the app on just those dogs (`#alert/<ids>`, or `#dog/<id>` for one), with a button for the shelter's own listing. A new dog whose breed couldn't be read is always sent.

## Gone home
When a dog drops off a shelter's list, `app/home.json` holds it under `leaving` for 3 days (`HOME_WAIT`), because listings do come back: in the first four days, 7 of 129 did, after up to 57 hours. Then it moves to `home` and appears in the app's pixel house (`#home`) for 90 days. A dog that is listed again leaves the house. Its card shows the listing's photo for as long as the shelter keeps it online; only the link is stored. Nobody moves while a shelter can't be read, or while more of its dogs are missing than listed.

## Staying up to date
The workflow stamps the published page with a hash of its code and writes the same hash to `version.txt`. When the app is opened or returned to, it compares the two and reloads if a newer version is out, or if its dogs are over 30 minutes old. It never reloads while a menu, card, form or unsaved alert is open.

## Saving alerts
`supabase/functions/alerts` (Supabase project `dog-watch`) keeps the alert list in a table only it can read. The app signs in with the `OWNER_PASSCODE` secret set in Supabase; changing it signs every device out. The workflow needs no key: it uses GitHub's identity token, and the function checks the repository id. The function can also send notifications from the app itself, but nothing uses that: alerts go through ntfy.

Alerts that link to dogs are held by ntfy for 3 minutes, so the app has been republished with those dogs by the time they arrive.

## Fees
Where a shelter's fee schedule can be read, new-dog alerts include the fee, and a separate alert is sent when the schedule changes (e.g. a fee special). The last known schedule is kept under `fees` in `seen.json`.
- Wright-Way: site-wide rates from https://wright-wayrescue.org/adoption-program-and-process (adult dog vs. puppy 9 months and younger) and the senior-adopter rate from https://wright-wayrescue.org/seniors.
- Border Tails: per-dog fee from each new dog's ShelterLuv entry (no schedule-change alert, since there is no site-wide schedule).

## Web app
`app/` is a public page listing every shelter's dogs, with filters, saved dogs and a page per dog. Each run writes its data to `app/dogs.json`. Breed, story, weight and similar details that are only on a dog's own page are read 40 dogs per run and refreshed every two weeks, so a new shelter fills in over a few hours. If a shelter can't be reached, its last known dogs stay up with a notice.

Each dog gets a health sign from the shelter's own tags and story (rules are `SERIOUS` and `SOME_CARE` in `watch.py`): red for serious, yellow for some care, green when the listing mentions no problems, and no sign when the listing says nothing. It is a reading of the text, not a medical judgement.

The app opens as a park (`app/park.js`): block-built dogs cross a field of grass, and tapping one opens its card. "Tiles" switches to the plain grid, and the choice is remembered. The block dogs are drawn in code from breed, age and id (`KINDS` holds the breed looks), so they don't show a dog's real coloring. Visitors whose device asks for reduced motion start in tiles.

To publish it: in the repository settings, set Pages > Source to "GitHub Actions", then add an Actions variable `PUBLISH_APP` with the value `true`. To take it down, delete the variable and unpublish the site under Pages.

To try it locally, run `python3 -m http.server -d app` after a run has written `app/dogs.json`.

Not included: PetHarbor (used by Chicago Animal Care and Control; its robots.txt disallows automated reading), Petfinder and Kendall County (both refuse automated requests), Chi-Town Pitties (Pawlytics disallows automated reading). The app links to the city and county pages instead.

## Shelters
- Wright-Way: https://adopt.wright-wayrescue.org/?speciesID=1&stageID=2
- Border Tails: https://www.bordertailsrescue.org/adoptable-dogs-copy (ShelterLuv)
- One Tail: https://www.onetail.org/available-pets/ (breed is read from each new dog's detail page)
- PAWS Chicago: https://www.pawschicago.org/our-work/pets-adoption/pets-available (breed and age are read from each new dog's detail page)
- Anti-Cruelty Society, Chicago Canine Rescue, Animal Care League, Anderson Humane, Heartland, NAWS, South Suburban, Tails, Champaign County, Animal Protective League (Springfield), Decatur and Macon County, Metro East, Clinton County (all ShelterLuv's public widget, no API key)
- The Buddy Foundation, Free Spirit Siberian Husky Rescue, Quad City Animal Welfare Center (their own sites)
- Animal Welfare League (24PetConnect's public list), Magnificent Mutts (RescueGroups' public toolkit), Project Hope (RescueGroups-hosted site; asks for 500 seconds between requests, so only its list page is read)

To add a ShelterLuv shelter, find `var GID = ...` in its adoptable-pets page source and add a `shelterluv(...)` entry to `SHELTERS` in `watch.py`. A newly added shelter records its current dogs on the first run without sending alerts.
