# Wright-Way dog watch
Checks rescue shelters' adoptable dogs every 30 minutes and pushes new dogs to ntfy (topic in the `NTFY_TOPIC` secret).
The checks are triggered by a cron-job.org job that calls the workflow's `workflow_dispatch` endpoint.
A daily "still watching" check-in is sent at 9 AM Central (GitHub's own schedule).
New dogs are logged in `new_dogs.log`.

## Fees
Where a shelter's fee schedule can be read, new-dog alerts include the fee, and a separate alert is sent when the schedule changes (e.g. a fee special). The last known schedule is kept under `fees` in `seen.json`.
- Wright-Way: site-wide rates from https://wright-wayrescue.org/adoption-program-and-process (adult dog vs. puppy 9 months and younger) and the senior-adopter rate from https://wright-wayrescue.org/seniors.
- Border Tails: per-dog fee from each new dog's ShelterLuv entry (no schedule-change alert, since there is no site-wide schedule).

## Web app
`app/` is a public page listing every shelter's dogs, with filters, saved dogs and a page per dog. Each run writes its data to `app/dogs.json`. Breed, story, weight and similar details that are only on a dog's own page are read 25 dogs per shelter per run and refreshed every two weeks, so a new shelter fills in over a few hours. If a shelter can't be reached, its last known dogs stay up with a notice.

To publish it: in the repository settings, set Pages > Source to "GitHub Actions", then add an Actions variable `PUBLISH_APP` with the value `true`. To take it down, delete the variable and unpublish the site under Pages.

To try it locally, run `python3 -m http.server -d app` after a run has written `app/dogs.json`.

Not included: PetHarbor (used by Chicago Animal Care and Control; its robots.txt disallows automated reading), Petfinder and Kendall County (both refuse automated requests). The app links to the city and county pages instead.

## Shelters
- Wright-Way: https://adopt.wright-wayrescue.org/?speciesID=1&stageID=2
- Border Tails: https://www.bordertailsrescue.org/adoptable-dogs-copy (ShelterLuv)
- One Tail: https://www.onetail.org/available-pets/ (breed is read from each new dog's detail page)
- PAWS Chicago: https://www.pawschicago.org/our-work/pets-adoption/pets-available (breed and age are read from each new dog's detail page)

To add a ShelterLuv shelter, find `var GID = ...` in its adoptable-pets page source and add an entry to `SHELTERS` in `watch.py` with `"fetch": fetch_shelterluv`. A newly added shelter records its current dogs on the first run without sending alerts.
