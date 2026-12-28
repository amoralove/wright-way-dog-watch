#!/usr/bin/env python3
"""Watch rescue shelters' adoptable dogs and notify on new arrivals."""
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

DIR = Path(__file__).resolve().parent
STATE = DIR / "seen.json"
LOG = DIR / "new_dogs.log"
WANTED = DIR / "wanted.txt"  # which dogs to send phone alerts for
APP = DIR / "app"  # the public web page; dogs.json there is its data

# Details that are only on a dog's own page: read at once for new dogs, and for
# this many already-listed dogs per run (all shelters together).
DETAILS_PER_RUN = 40
DETAILS_MAX_AGE_DAYS = 14
ALERT_SERVICE = "https://xfpxvmizwveehhyrfkkf.supabase.co/functions/v1/alerts"
APP_URL = "https://amoralove.github.io/wright-way-dog-watch/"
STORY_CHARS = 320  # the app shows an excerpt and links to the shelter for the rest
MAX_PHOTOS = 6
HOME_WAIT = timedelta(days=3)  # dogs taken down by mistake have come back after as long as 57 hours
HOME_KEEP = timedelta(days=90)

# What seen.json keeps about a dog; the last group only while the dog is listed.
KEPT = ("name", "age", "breed")
KEPT_WHILE_LISTED = ("sex", "weight", "fee", "story", "health", "checked")

PET_RE = re.compile(
    r"animalID=(\d+)\">\s*<div class=\"pet-image\"><img src='([^']*)'"
    r'.*?pet-name">([^<]*)<.*?pet-sex">([^<]*)<.*?pet-age">([^<]*)<.*?pet-breed">([^<]*)<',
    re.S,
)


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=75) as r:
        return r.read().decode("utf-8", "replace")


def fetch_wright_way(shelter):
    base = "https://adopt.wright-wayrescue.org/pet.php?animalID="
    dogs = {}
    for aid, photo, name, sex, age, breed in PET_RE.findall(get(shelter["page"])):
        dogs[aid] = {
            "name": html.unescape(name).strip(),
            "age": html.unescape(age).strip(),
            "breed": html.unescape(breed).strip(),
            "url": base + aid,
            "sex": {"9792": "Female", "9794": "Male"}.get(sex.strip("&#; "), ""),
            "photo": "" if "Not-Available" in photo else html.unescape(photo),
        }
    return dogs


def page_text(url):
    """Visible text of a page, whitespace collapsed (for reading fee schedules)."""
    t = re.sub(r"<script.*?</script>|<style.*?</style>", " ", get(url), flags=re.S)
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", t)).split())


def excerpt(text):
    """Plain-text start of a dog's story, cut at a word."""
    text = " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())
    if len(text) <= STORY_CHARS:
        return text
    return text[:STORY_CHARS].rsplit(" ", 1)[0].rstrip(",.;:!-") + "…"


# What a listing says about health, as (pattern, how to say it). "Serious" means
# life-threatening, or needing major or ongoing treatment. This is only a reading of
# the shelter's own words, never a medical judgement.
SERIOUS = [
    (r"heartworm ?(\+|pos)|heartworm treatment|treat\w* for heartworm|has heartworm", "Heartworm"),
    (r"epilep|seizure", "Seizures"),
    (r"cancer|lymphoma|\bmalignan", "Cancer"),
    (r"heart failure|heart disease", "Heart disease"),
    (r"(kidney|renal|liver) (disease|failure)", "Kidney or liver disease"),
    (r"diabet", "Diabetes"),
    (r"cushing", "Cushing's disease"),
    (r"megaesophagus", "Megaesophagus"),
    (r"hydrocephalus", "Hydrocephalus"),
    (r"hypoplastic trachea|obstructive airway", "Breathing condition"),
    (r"hospice|terminal", "Hospice care"),
    (r"paraly|\bivdd\b", "Paralysis or spinal disease"),
    (r"medical alert|special care - medical|^medical needs$|^medical addendum", "Medical needs flagged by shelter"),
]
SOME_CARE = [
    (r"heart murmur", "Heart murmur"),
    (r"arthritis", "Arthritis"),
    (r"allerg(y|ies)", "Allergies"),
    (r"luxat|dysplasia|joint/limb|lordosis", "Joint or limb problem"),
    (r"\btripod\b|three[- ]legged|amputat", "Missing a leg"),
    (r"\bblind\b(?! date)|visually impaired|cataract|vision loss", "Vision loss"),
    (r"\bdeaf\b|hearing loss|hard of hearing", "Hearing loss"),
    (r"dry eye|cherry eye|trichiasis", "Eye condition"),
    (r"ear infection", "Ear infections"),
    (r"\bmass(es)?\b|\btumou?r", "Mass or growth"),
    (r"dental (recommend|disease|surgery)|base narrow", "Dental care"),
    (r"weight management|overweight", "Weight plan"),
    (r"dietary needs|special diet|prescription (food|diet)", "Special diet"),
    (r"pain$|daily medication|on medication|medication for|supplements recommended", "Medication"),
    (r"incontinen", "Incontinence"),
    (r"collapsing trachea|stenotic nares", "Airway condition"),
    (r"surg\w*( procedure)? (recommended|planned|needed)|needs surgery|previous major surgery", "Surgery"),
    (r"hooded vulva|\bmange\b|medical condition|^special needs$", "Other medical care"),
]
# Sentences that say a problem is absent, tested for or prevented.
NOT_ILL = re.compile(
    r"\b(no|not|never|without|negative|free of|hypoallergenic|tested|test|preventative|preventive|prevention|survived|if you)\b", re.I
)


def health_notes(phrases):
    """{"serious": [...], "care": [...]} named in the given tags or sentences."""
    found = {"serious": [], "care": []}
    for phrase in phrases:
        for level, rules in (("serious", SERIOUS), ("care", SOME_CARE)):
            for pattern, label in rules:
                if re.search(pattern, phrase.strip(), re.I) and label not in found[level]:
                    found[level].append(label)
    return found


def set_story(dog, text):
    """Keep an excerpt of the story, and what the whole of it says about health."""
    dog["story"] = excerpt(text)
    plain = html.unescape(re.sub(r"<[^>]+>", ". ", text))
    sentences = [x for x in re.split(r"[.!?;\n]+", plain) if not NOT_ILL.search(x)]
    dog["health"] = {"read": bool(plain.strip(" .")), **health_notes(sentences)}


def health_of(dog):
    """The sign shown in the app: serious, care, ok, or "" when the listing says nothing."""
    story, tags = dog.get("health") or {}, dog.get("traits", [])
    notes = health_notes(tags)
    for level in notes:
        notes[level] += [n for n in story.get(level, []) if n not in notes[level]]
    level = next((k for k in ("serious", "care") if notes[k]), "ok" if tags or story.get("read") else "")
    return {"level": level, "notes": notes["serious"] + notes["care"]}


def wright_way_details(dog):
    m = re.search(r'Description:</div>\s*<div class="pet-breed">(.*?)</div>', get(dog["url"]), re.S)
    if m:
        set_story(dog, m.group(1))


def wright_way_fees():
    """Wright-Way lists fees site-wide, not per dog."""
    text = page_text("https://wright-wayrescue.org/adoption-program-and-process")
    fees = {}
    for label, pat in (("Adult dog", r"Adult Dog:\s*\$(\d+)"), ("Puppy", r"PUPPY:\s*\$(\d+)")):
        m = re.search(pat, text, re.I)
        if m:
            fees[label] = f"${m.group(1)}"
    m = re.search(r"\$(\d+) for dogs", page_text("https://wright-wayrescue.org/seniors"))
    if m:
        fees["Senior adopters"] = f"${m.group(1)}"
    return fees


def wright_way_fee(dog, fees):
    """Puppy rate is for dogs 9 months and younger."""
    months = age_in_months(dog["age"])
    if months is None:
        return ""
    return fees.get("Puppy" if months <= 9 else "Adult dog", "")


def age_in_months(age):
    """'3 weeks' / '5 months' / '1 year, 9 months' -> months, or None."""
    parts = re.findall(r"(\d+)\s*(week|month|year)", age, re.I)
    if not parts:
        return None
    per = {"week": 0.25, "month": 1, "year": 12}
    return sum(int(n) * per[u.lower()] for n, u in parts)


def age_from_months(months):
    """Turn an age in months into '3 months' / '2 years'."""
    if months < 12:
        n, unit = months, "month"
    else:
        n, unit = months // 12, "year"
    return f"{n} {unit}{'s' if n != 1 else ''}"


def age_from_birthday(ts):
    """Turn a Unix-timestamp birthday into '3 months' / '2 years'."""
    try:
        days = (datetime.now() - datetime.fromtimestamp(int(ts))).days
    except (TypeError, ValueError):
        return ""
    return age_from_months(max(days * 12 // 365, 0))


def shelterluv_photos(photos):
    """Photos come as a list or as a {"1": {...}} map."""
    if isinstance(photos, dict):
        photos = [photos[k] for k in sorted(photos, key=lambda k: int(k) if k.isdigit() else 0)]
    return [p for p in photos or [] if p.get("url")][:MAX_PHOTOS]


def fetch_shelterluv(shelter):
    """Shelters that embed ShelterLuv's adoptable-pets widget (needs the GID)."""
    url = f"https://www.shelterluv.com/api/v3/available-animals/{shelter['gid']}"
    dogs = {}
    for a in json.loads(get(url)).get("animals", []):
        if a.get("species") != "Dog" or not a.get("adoptable", 1):
            continue
        breed = a.get("breed") or ""
        if a.get("secondary_breed"):
            breed = f"{breed} / {a['secondary_breed']}"
        photos = shelterluv_photos(a.get("photos"))
        dogs[a["uniqueId"]] = {
            "name": (a.get("name") or "").strip(),
            "age": age_from_birthday(a.get("birthday")),
            "breed": breed.strip(),
            "url": a.get("public_url") or shelter["page"],
            "sex": a.get("sex") or "",
            "photo": (photos[0].get("preview_url") or photos[0]["url"]) if photos else "",
            "photos": [p["url"] for p in photos],
            "weight": (a.get("weight_group") or "").replace(")", " lbs)"),
            "location": a.get("location") or "",
            "traits": a.get("attributes") or [],
        }
    return dogs


def shelterluv_details(dog):
    """The adoption fee is only on each animal's ShelterLuv page."""
    page = html.unescape(get(dog["url"]))
    m = re.search(r'"kennel_description":("(?:[^"\\]|\\.)*")', page)
    if m:
        set_story(dog, json.loads(m.group(1), strict=False))
    m = re.search(r'"adoptionFee":"([^"]*)"', page)
    if m and m.group(1):
        dog["fee"] = m.group(1).replace(".00", "")


ONETAIL_RE = re.compile(
    r'single-profile" data-name="([^"]*)" data-attributes="([^"]*)">.*?animal_id=(\d+)">(?:<img[^>]*?src="([^"]*)")?',
    re.S,
)
STAT_RE = re.compile(
    r"stats-header'>\s*([^<]*?)\s*</div>\s*<div class='stats-content'>\s*([^<]*?)\s*</div>"
)


def fetch_onetail(shelter):
    """One Tail's WordPress plugin; the list page has name, type and age in months."""
    dogs = {}
    for name, attrs, aid, photo in ONETAIL_RE.findall(get(shelter["page"])):
        a = json.loads(urllib.parse.unquote(attrs))
        if a.get("petType") != "Dog":
            continue
        dogs[aid] = {
            "name": html.unescape(name).strip(),
            "age": age_from_months(int(a["age"])) if a.get("age") is not None else "",
            "breed": "",
            "url": f"https://www.onetail.org/animal-details?animal_id={aid}",
            "sex": a.get("gender") or "",
            "photo": html.unescape(photo),
            "location": a.get("location") or "",
        }
    return dogs


def onetail_details(dog):
    """Breed (and exact age) are only on each dog's detail page."""
    page = get(dog["url"])
    stats = dict(STAT_RE.findall(page))
    dog["weight"] = html.unescape(stats.get("Weight", ""))
    m = re.search(r"pet-name-single'>.*?</div>\s*<div>(.*?)</div>", page, re.S)
    if m:
        set_story(dog, m.group(1))
    dog["breed"] = html.unescape(stats.get("Breed", ""))
    dog["age"] = html.unescape(stats.get("Age", "")) or dog["age"]


PAWS_RE = re.compile(
    r'href="/pet-available-for-adoption/showdog/(\d+)">(?:(?!</a>).)*?<img src="([^"]*)"(?:(?!</a>).)*?<h3>([^<]*)</h3>', re.S
)
PAWS_STAT_RE = re.compile(r"<h4>\s*([^<]*?)\s*</h4>\s*(?:<span></span>\s*)?<p>\s*([^<]*?)\s*</p>")


def fetch_paws(shelter):
    """PAWS Chicago's list page only has names (each dog may appear twice)."""
    base = "https://www.pawschicago.org/pet-available-for-adoption/showdog/"
    return {
        aid: {
            "name": html.unescape(name).strip(),
            "age": "",
            "breed": "",
            "url": base + aid,
            "sex": "",
            "photo": html.unescape(photo),
        }
        for aid, photo, name in PAWS_RE.findall(get(shelter["page"]))
    }


def paws_details(dog):
    """Breed and age are only on each dog's detail page."""
    stats = dict(PAWS_STAT_RE.findall(get(dog["url"])))
    dog["breed"] = html.unescape(stats.get("Breed", ""))
    dog["age"] = html.unescape(stats.get("Age", "")).lower()
    dog["sex"] = stats.get("Gender", "")
    dog["weight"] = stats.get("Weight", "")


def fetch_husky(shelter):
    """Free Spirit's list page has everything but the story."""
    dogs = {}
    for part in get(shelter["page"]).split('class="pet-listing row')[1:]:
        m = re.search(r'available-dogs/(\d+)">\s*<img[^>]*src="([^"]*)"', part)
        name = re.search(r'pet-listing-name">([^<]*)<', part)
        if not m or not name:
            continue
        facts = [html.unescape(f).strip() for f in re.findall(r'<div class="mr-2">([^<]*)</div>', part)]
        dogs[m.group(1)] = {
            "name": html.unescape(name.group(1)).strip(),
            "age": next((f.replace(" old", "") for f in facts if f.endswith(" old")), ""),
            "breed": facts[0] if facts else "",
            "url": f"{shelter['page']}/{m.group(1)}",
            "sex": next((f for f in facts if f in ("Male", "Female")), ""),
            "photo": urllib.parse.urljoin(shelter["page"], m.group(2)),
            "weight": next((f for f in facts if f.endswith("lbs.")), ""),
        }
    return dogs


def husky_details(dog):
    m = re.search(r"More Info</i></strong></div>\s*<div[^>]*>(.*?)</div>", get(dog["url"]), re.S)
    if m:
        set_story(dog, m.group(1))


QCAWC_RE = re.compile(
    r'<a href="[^"]*/adopt/pet/(\d+)">\s*<img src="([^"]*)".*?<h1>Hi, I\'m ([^<]*)</h1>.*?<em>([^<]*)</em>', re.S
)


def fetch_qcawc(shelter):
    """Quad City's list page has name, photo and age."""
    return {
        aid: {
            "name": html.unescape(name).strip(),
            "age": " ".join(age.split()),
            "breed": "",
            "url": f"https://qcawc.org/adopt/pet/{aid}",
            "sex": "",
            "photo": urllib.parse.urljoin(shelter["page"], html.unescape(photo)),
        }
        for aid, photo, name, age in QCAWC_RE.findall(get(shelter["page"]))
    }


def qcawc_details(dog):
    page = get(dog["url"])
    stats = dict(re.findall(r"<td>\s*([^<]*?):\s*</td>\s*<td>\s*([^<]*?)\s*</td>", page))
    dog["breed"] = html.unescape(stats.get("Breed", ""))
    dog["sex"] = stats.get("Gender", "")
    m = re.search(r"<h2>About Me</h2>.*?<p>(.*?)</p>", page, re.S)
    if m:
        set_story(dog, m.group(1))


BUDDY_RE = re.compile(
    r'<a href="(https://www\.thebuddyfoundation\.org/buddies/([a-z0-9-]+)/)"[^>]*>\s*<img src="([^"]*)".*?<h2>([^<]*)</h2>',
    re.S,
)


def fetch_buddy(shelter):
    """The Buddy Foundation's list page only has names and photos."""
    return {
        aid: {
            "name": html.unescape(name).strip().title(),
            "age": "",
            "breed": "",
            "url": url,
            "sex": "",
            "photo": urllib.parse.urljoin(url, photo),
        }
        for url, aid, photo, name in BUDDY_RE.findall(get(shelter["page"]))
    }


def buddy_details(dog):
    page = get(dog["url"])
    found = re.findall(r'info-table-label">([^<]*)</span>\s*<span class="info-table-value">(?:<a[^>]*>)?([^<]*)<', page)
    stats = {k.strip(): html.unescape(v).strip() for k, v in found}
    dog["breed"] = stats.get("Breed", "")
    dog["age"] = stats.get("Age", "").lower()
    dog["sex"] = stats.get("Sex", "")
    dog["weight"] = stats.get("Weight", "").lower()
    m = re.search(r'full-description">(.*?)</div>', page, re.S)
    if m:
        set_story(dog, m.group(1))


PETCONNECT_RE = re.compile(r'id="Result_(\w+)".*?(?=id="Result_|<nav|$)', re.S)


def fetch_24petconnect(shelter):
    """24PetConnect's public list, 30 dogs a page."""
    dogs, start = {}, 0
    while start < 600:
        page = get(f"{shelter['page']}?at=DOG" + (f"&index={start}" if start else ""))
        for m in PETCONNECT_RE.finditer(page):
            aid, block = m.group(1), m.group(0)
            f = dict(re.findall(r'class="text_(\w+) results">([^<]*)<', block))
            photo = re.search(r'<img src="([^"]*)"', block)
            sex = f.get("Gender", "")
            dogs[aid] = {
                "name": html.unescape(f.get("Name", "")).split("(")[0].strip().title() or aid,
                "age": f.get("Age", "").replace(" old", "").strip(),
                "breed": html.unescape(f.get("Breed", "")).replace(" and ", " / ").strip(),
                "url": f"{shelter['page']}/Details/{shelter['code']}/{aid}",
                "sex": "Female" if "Female" in sex else "Male" if "Male" in sex else "",
                "photo": urllib.parse.urljoin(shelter["page"], photo.group(1)) if photo else "",
            }
        total = re.search(r"Animals: \d+ - (\d+) of (\d+)", page)
        if not total or int(total.group(1)) >= int(total.group(2)):
            break
        start += 30
        time.sleep(1)
    return dogs


TOOLKIT_RE = re.compile(
    r'PetInfoAnimalName\d+">\s*<a [^>]*?toolkitFocusPet_0\(0, (\d+),[^>]*>([^<]*)</a>.*?PetInfoAnimalBreed\d+"[^>]*>([^<]*)<', re.S
)


def fetch_rescuegroups_toolkit(shelter):
    """The public list RescueGroups' free toolkit shows on a shelter's own page."""
    base = f"https://toolkit.rescuegroups.org/j/3/grid3_layout.php?toolkitIndex=0&toolkitKey={shelter['toolkit']}"
    dogs = {}
    for n in range(1, 21):
        page = get(base + (f"&page_0={n}" if n > 1 else ""))
        photos = dict(re.findall(r"toolkitFocusPet_0\(0, (\d+),[^>]*>\s*<div[^>]*url\(([^)]*)\)", page))
        found = {
            aid: {
                "name": html.unescape(name).strip(),
                "age": "",
                "breed": html.unescape(breed).strip(),
                "url": f"{shelter['page']}#action_0=pet&animalID_0={aid}&petIndex_0=0",
                "sex": "",
                "photo": photos.get(aid, ""),
            }
            for aid, name, breed in TOOLKIT_RE.findall(page)
        }
        if not set(found) - set(dogs):
            break
        dogs.update(found)
        time.sleep(1)
    return dogs


RG_SITE_RE = re.compile(
    r"<a href='/animals/detail\?AnimalID=(\d+)'>\s*([^<]*?)\s*</a>.*?<td[^>]*>\s*Dog - ([^<]*)</td>\s*<td[^>]*>([^<]*)</td>(.*?)</tr>", re.S
)


def fetch_rescuegroups_site(shelter):
    """A shelter site hosted by RescueGroups. It asks for 500 seconds between
    requests, so only this one page is read each run and never the dogs' own pages."""
    dogs = {}
    for aid, name, breed, sex, rest in RG_SITE_RE.findall(get(shelter["page"])):
        photo = re.search(r'<img src="([^"?]*)', rest)
        dogs[aid] = {
            "name": html.unescape(name),
            "age": "",
            "breed": html.unescape(breed).strip(),
            "url": urllib.parse.urljoin(shelter["page"], f"/animals/detail?AnimalID={aid}"),
            "sex": sex.strip(),
            "photo": photo.group(1) if photo else "",
        }
    return dogs


def shelterluv(key, name, city, area, gid, page):
    """An entry for a shelter that posts its dogs with ShelterLuv's public widget."""
    return {
        "key": key, "name": name, "city": city, "area": area, "gid": gid, "page": page,
        "fetch": fetch_shelterluv, "details": shelterluv_details,
    }


CHICAGO, ILLINOIS = "Chicago area", "Elsewhere in Illinois"

# "key" is used in seen.json; never change it once a shelter has been watched.
SHELTERS = [
    {
        "key": "wright-way",
        "name": "Wright-Way",
        "city": "Morton Grove",
        "area": CHICAGO,
        "page": "https://adopt.wright-wayrescue.org/?speciesID=1&stageID=2",
        "fetch": fetch_wright_way,
        "details": wright_way_details,
        "fees": wright_way_fees,
        "fee_for": wright_way_fee,
        "fees_page": "https://wright-wayrescue.org/adoption-program-and-process",
    },
    {
        "key": "border-tails",
        "name": "Border Tails",
        "city": "Des Plaines",
        "area": CHICAGO,
        "page": "https://www.bordertailsrescue.org/adoptable-dogs-copy",
        "gid": 45923,
        "fetch": fetch_shelterluv,
        "details": shelterluv_details,
    },
    {
        "key": "one-tail",
        "name": "One Tail",
        "city": "Chicago",
        "area": CHICAGO,
        "page": "https://www.onetail.org/available-pets/",
        "fetch": fetch_onetail,
        "details": onetail_details,
    },
    {
        "key": "paws-chicago",
        "name": "PAWS Chicago",
        "city": "Chicago",
        "area": CHICAGO,
        "page": "https://www.pawschicago.org/our-work/pets-adoption/pets-available",
        "fetch": fetch_paws,
        "details": paws_details,
    },
    shelterluv("anti-cruelty", "Anti-Cruelty Society", "Chicago", CHICAGO, 100000846, "https://anticruelty.org/adoptable"),
    shelterluv("chicago-canine", "Chicago Canine Rescue", "Chicago", CHICAGO, 100002271, "https://chicagocaninerescue.org/available-pets/"),
    shelterluv("animal-care-league", "Animal Care League", "Oak Park", CHICAGO, 278, "https://www.animalcareleague.org/dogs"),
    shelterluv("anderson", "Anderson Humane", "North Aurora", CHICAGO, 31341, "https://ahconnects.org/adopt/"),
    shelterluv("heartland", "Heartland Animal Shelter", "Northbrook", CHICAGO, 5335, "https://heartlandanimalshelter.org/adoptable-dogs/"),
    shelterluv("naws", "NAWS Humane Society", "Mokena", CHICAGO, 5835, "https://nawsus.org/adoptable-pets/"),
    shelterluv("south-suburban", "South Suburban Humane Society", "Chicago Heights", CHICAGO, 100000332, "https://southsuburbanhumane.org/dogs-for-adoption"),
    shelterluv("tails", "Tails Humane Society", "DeKalb", CHICAGO, 100000307, "https://www.tailshumanesociety.org/dogsforadoption/"),
    {
        "key": "animal-welfare-league",
        "name": "Animal Welfare League",
        "city": "Chicago Ridge",
        "area": CHICAGO,
        "page": "https://24petconnect.com/AWLAdoptablePets",
        "code": "AWLI",
        "fetch": fetch_24petconnect,
    },
    {
        "key": "magnificent-mutts",
        "name": "Magnificent Mutts Rescue",
        "city": "Hillside",
        "area": CHICAGO,
        "page": "https://www.magnificentmutts.org/adopt/dogs/",
        "toolkit": "WWWQWkTw",
        "fetch": fetch_rescuegroups_toolkit,
    },
    {
        "key": "project-hope",
        "name": "Project Hope Animal Rescue",
        "city": "Gilberts",
        "area": CHICAGO,
        "page": "https://projecthopearf.rescuegroups.org/animals/list?Species=Dog",
        "fetch": fetch_rescuegroups_site,
    },
    {
        "key": "buddy",
        "name": "The Buddy Foundation",
        "city": "Arlington Heights",
        "area": CHICAGO,
        "page": "https://www.thebuddyfoundation.org/buddies/dogs/",
        "fetch": fetch_buddy,
        "details": buddy_details,
    },
    {
        "key": "free-spirit-husky",
        "name": "Free Spirit Siberian Husky Rescue",
        "city": "Harvard",
        "area": CHICAGO,
        "page": "https://www.huskyrescue.org/pets/available-dogs",
        "fetch": fetch_husky,
        "details": husky_details,
    },
    shelterluv("champaign", "Champaign County Humane Society", "Champaign", ILLINOIS, 2762, "https://www.cuhumane.org/adoption/search-for-adoptable-pets/"),
    shelterluv("apl", "Animal Protective League", "Springfield", ILLINOIS, 1297, "https://www.apl-shelter.org/dogs"),
    shelterluv("decatur", "Humane Society of Decatur and Macon County", "Decatur", ILLINOIS, 100004678, "https://www.hsdmc.org/adopt-a-pet.html"),
    shelterluv("metro-east", "Metro East Humane Society", "Edwardsville", ILLINOIS, 7337, "https://www.mehs.org/adoptable-dogs"),
    shelterluv("clinton-county", "Clinton County Humane Society", "Breese", ILLINOIS, 100000122, "https://new.shelterluv.com/matchme/adopt/ILCC/Dog"),
    {
        "key": "quad-city",
        "name": "Quad City Animal Welfare Center",
        "city": "Milan",
        "area": ILLINOIS,
        "page": "https://qcawc.org/adopt/dogs",
        "fetch": fetch_qcawc,
        "details": qcawc_details,
    },
]


def notify(title, msg, click, priority="high", listing=""):
    """Push to phone via ntfy.sh (topic name in topic.txt)."""
    topic = os.environ.get("NTFY_TOPIC") or (DIR / "topic.txt").read_text().strip()
    req = urllib.request.Request(
        f"https://ntfy.sh/{topic}",
        data=msg.encode("utf-8"),
        headers={"Title": title, "Tags": "dog", "Click": click, "Priority": priority},
    )
    if "#" in click:  # links to dogs: ntfy holds it until the app has been republished with them
        req.add_header("Delay", "3m")
    if listing:  # a button under the alert
        req.add_header("Actions", f'view, Shelter listing, url="{listing}"')
    urllib.request.urlopen(req, timeout=30).read()


def read_details(shelter, dogs, ids, now):
    """Fill in what is only on each dog's own page."""
    for k in ids:
        try:
            shelter["details"](dogs[k])
            dogs[k]["health"] = dogs[k].get("health") or {"read": False}
            if dogs[k]["breed"]:
                dogs[k]["checked"] = now[:10]
        except Exception as e:
            print(f"{now} {shelter['name']}: details failed for {dogs[k]['name']}: {e}", file=sys.stderr)
        time.sleep(1)


def refresh_details(current, state, now):
    """Read missing or old details for a few dogs that are already listed."""
    cutoff = (datetime.now() - timedelta(days=DETAILS_MAX_AGE_DAYS)).strftime("%Y-%m-%d")
    left = DETAILS_PER_RUN
    # Shelters whose list pages don't show breeds go first; search and alerts need those.
    lacking = {k for k, dogs in current.items() if any(not d["breed"] for d in dogs.values())}
    for shelter in sorted(SHELTERS, key=lambda s: s["key"] not in lacking):
        dogs = current.get(shelter["key"], {})
        due = [k for k, d in dogs.items() if d["checked"] < cutoff or not d["health"]][:left]
        if "details" in shelter and due:
            read_details(shelter, dogs, due, now)
            remember(state[shelter["key"]], dogs)
            left -= len(due)


def app_call(what, **more):
    """Ask the app's alert service (supabase/functions/alerts), proving we're this repository's
    workflow with GitHub's own identity token. None outside a workflow run."""
    url = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL")
    if not url:
        return None
    ask = urllib.request.Request(
        url + "&audience=dog-watch", headers={"Authorization": f"Bearer {os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN']}"}
    )
    token = json.loads(urllib.request.urlopen(ask, timeout=20).read())["value"]
    req = urllib.request.Request(
        ALERT_SERVICE,
        data=json.dumps({"do": what, **more}).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
    )
    return json.loads(urllib.request.urlopen(req, timeout=30).read())


def sync_wanted():
    """Copy the list saved in the app to wanted.txt; if it can't be read, wanted.txt stays as it was."""
    try:
        saved = app_call("wanted")
    except Exception as e:
        print(f"alert list not read, using wanted.txt: {type(e).__name__} {e}", file=sys.stderr)
        return
    if saved and saved["wanted"] != load_wanted():
        notes = [x for x in WANTED.read_text().splitlines() if x.startswith("#")] if WANTED.exists() else []
        WANTED.write_text("\n".join([*notes, *saved["wanted"]]) + "\n")


def load_wanted():
    """Lines of wanted.txt, lower case; no lines means every new dog is wanted."""
    lines = WANTED.read_text().splitlines() if WANTED.exists() else []
    return [w for w in (line.split("#")[0].strip().lower() for line in lines) if w]


def fits_filter(dog, shelter, token):
    """Whether a dog passes one "kind:value" part, exactly as the app's own filters would."""
    kind, _, value = token.partition(":")
    if kind == "sex":
        return dog["sex"].lower() == value
    if kind == "health":
        return (health_of(dog)["level"] or "none") == value
    if kind == "shelter":
        return shelter["key"] == value
    if kind == "area":
        return re.sub(r"[^a-z]+", "-", shelter["area"].lower()) == value
    if kind == "age":
        months, limits = age_in_months(dog["age"]), re.fullmatch(r"(\d+)-(\d+)", value)
        return bool(limits) and months is not None and int(limits[1]) <= months < int(limits[2])
    return False


def is_wanted(dog, wanted, shelter):
    """True if every part of some wanted line fits the dog. An unknown breed fits any word,
    but "kind:value" filters are always applied."""
    months = age_in_months(dog["age"])
    text = f"{dog['breed']} {dog['sex']}".lower()
    if months is not None:
        text += " puppy" if months < 12 else " senior" if months >= 96 else " adult"
    joined = re.sub(r"[^a-z]", "", dog["breed"].lower())  # so "pitbull" finds "Pit Bull"

    def fits(word):
        if ":" in word:
            return fits_filter(dog, shelter, word)
        return not dog["breed"] or re.search(r"\b" + re.escape(word), text) or (len(word) > 5 and word in joined)

    return any(all(fits(w) for w in line.split()) for line in wanted)


def describe(d):
    text = f"{d['name']} - {d['age'] or 'age not listed'}, {d['breed'] or 'breed not listed'}"
    return text + (f" - {d['fee']} fee" if d["fee"] else "")


def wanted_label(line):
    """A wanted line in plain words, e.g. "husky, female, health okay"."""
    names = {s["key"]: s["name"] for s in SHELTERS}
    health = {"ok": "health okay", "care": "some care needed", "serious": "serious health", "none": "health not listed"}
    areas = {re.sub(r"[^a-z]+", "-", s["area"].lower()): s["area"] for s in SHELTERS}
    parts = []
    for word in line.split():
        kind, _, value = word.partition(":")
        if kind == "age" and re.fullmatch(r"\d+-\d+", value):
            low, high = (int(n) // 12 for n in value.split("-"))
            parts.append(f"under {high}" if not low else f"{low} and up" if high > 40 else f"{low} to {high - 1} years")
        else:
            parts.append({"health": health, "shelter": names, "area": areas}.get(kind, {}).get(value, value or word))
    return ", ".join(parts)


def app_link(ids):
    """The app showing just these dogs ("shelter:id"), or the dog's own page if there is one."""
    ids = [urllib.parse.quote(i, safe="") for i in ids]
    if len(ids) == 1:
        return f"{APP_URL}#dog/{ids[0]}"
    return f"{APP_URL}#alert" + (f"/{','.join(ids)}" if len(ids) <= 40 else "")


def announce_wanted(wanted, current, state, resend=False):
    """When wanted.txt changes, or on request, send the listed dogs that already match."""
    if wanted == state.get("wanted", []) and not resend:
        return
    if wanted:
        hits = [
            (f"{s['key']}:{k}", f"{describe(d)} ({s['name']})")
            for s in SHELTERS
            for k, d in current.get(s["key"], {}).items()
            if d["breed"] and is_wanted(d, wanted, s)
        ]
        found = [text for _, text in hits]
        more = [f"...and {len(found) - 15} more in the app"] if len(found) > 15 else []
        notify(
            f"{len(found)} dog{' matches' if len(found) == 1 else 's match'} your list now",
            "\n".join([f"Watching for: {'; '.join(map(wanted_label, wanted))}", *found[:15], *more]),
            app_link([i for i, _ in hits]) if hits else APP_URL,
        )
    state["wanted"] = wanted


def remember(seen, dogs):
    """Save dogs, keeping known values where the list page has none."""
    for k in set(seen) - set(dogs):
        seen[k] = {f: seen[k][f] for f in KEPT if f in seen[k]}
    for k, d in dogs.items():
        old = seen.get(k, {})
        for f in KEPT + KEPT_WHILE_LISTED:
            d[f] = d.get(f) or old.get(f, "")
        seen[k] = {f: d[f] for f in KEPT + KEPT_WHILE_LISTED if d[f] or f in KEPT}


def track_home(home, before, current, now):
    """Follow dogs that leave the listings: "leaving" while it could be a mistake, then "home".

    before is the app's last list of dogs. A shelter that couldn't be read isn't in current, so
    its dogs neither leave nor finish waiting. A dog that is listed again is taken back out."""
    listed = {f"{key}:{aid}" for key, dogs in current.items() for aid in dogs}
    leaving = {d["id"]: d for d in home["leaving"] if d["id"] not in listed}
    done = {d["id"]: d for d in home["home"] if d["id"] not in listed}
    for d in before:
        if d["shelter"] in current and d["id"] not in listed and d["id"] not in leaving and d["id"] not in done:
            leaving[d["id"]] = {f: d[f] for f in ("id", "shelter", "name", "age", "months", "breed", "sex", "photo")} | {"left": now}
    when = lambda t: datetime.strptime(t, "%Y-%m-%d %H:%M")
    waiting = Counter(d["shelter"] for d in leaving.values())
    for i, d in list(leaving.items()):
        key = d["shelter"]
        # More dogs missing than listed looks like a broken page, so those keep waiting.
        broken = waiting[key] > 5 and waiting[key] > len(current.get(key, ()))
        if key in current and not broken and when(now) - when(d["left"]) >= HOME_WAIT:
            done[i] = leaving.pop(i)
    done = {i: d for i, d in done.items() if when(now) - when(d["left"]) < HOME_KEEP}
    newest = lambda dogs: sorted(dogs.values(), key=lambda d: (d["left"], d["id"]), reverse=True)
    return {"leaving": newest(leaving), "home": newest(done)}


def export_app(current, now):
    """Write the web page's data. A shelter that failed keeps its last known dogs."""
    APP.mkdir(exist_ok=True)
    path = APP / "dogs.json"
    old = json.loads(path.read_text()) if path.exists() else {"shelters": [], "dogs": []}
    old_info = {s["key"]: s for s in old["shelters"]}
    posted = {}  # dog page -> when the watcher first saw it (UTC)
    for line in LOG.read_text().splitlines() if LOG.exists() else []:
        parts = line.split("\t")
        posted.setdefault(parts[-1], parts[0])

    home_path = APP / "home.json"
    home = json.loads(home_path.read_text()) if home_path.exists() else {"leaving": [], "home": []}
    home_path.write_text(json.dumps(track_home(home, old["dogs"], current, now), indent=0, ensure_ascii=False))

    out = {"wanted": load_wanted(), "shelters": [], "dogs": []}
    for shelter in SHELTERS:
        key = shelter["key"]
        info = {f: shelter[f] for f in ("key", "name", "page", "city", "area")}
        if key in current:
            for aid, d in current[key].items():
                out["dogs"].append({
                    "id": f"{key}:{aid}",
                    "shelter": key,
                    "name": d["name"],
                    "age": d["age"],
                    "months": age_in_months(d["age"]),
                    "breed": d["breed"],
                    "sex": d["sex"],
                    "photo": d["photo"],
                    "photos": d.get("photos") or ([d["photo"]] if d["photo"] else []),
                    "weight": d["weight"],
                    "fee": d["fee"],
                    "story": d["story"],
                    "location": d.get("location", ""),
                    "traits": d.get("traits", []),
                    "health": health_of(d),
                    "url": d["url"],
                    "posted": posted.get(d["url"], ""),
                })
        else:
            info["down_since"] = old_info.get(key, {}).get("down_since") or now
            out["dogs"] += [d for d in old["dogs"] if d["shelter"] == key]
        out["shelters"].append(info)
    path.write_text(json.dumps(out, indent=0, ensure_ascii=False))
    # Not committed: it changes every run.
    (APP / "status.json").write_text(json.dumps({"checked": now}))


def load_state():
    if not STATE.exists():
        return {}
    state = json.loads(STATE.read_text())
    # Old format was a flat {animalID: dog} map for Wright-Way only.
    if state and all("name" in v for v in state.values()):
        state = {"wright-way": state}
    return state


def check_fees(shelter, state, now):
    """Read a shelter's fee schedule and alert when it changes (e.g. a fee special)."""
    key, name = shelter["key"], shelter["name"]
    try:
        fees = shelter["fees"]()
    except Exception as e:
        print(f"{now} {name}: fee check failed: {e}", file=sys.stderr)
        return {}
    if not fees:
        # Page layout changed; keep the last known schedule.
        print(f"{now} {name}: no fees parsed; skipping", file=sys.stderr)
        return {}

    known = state.setdefault("fees", {})
    old = known.get(key)
    known[key] = fees
    STATE.write_text(json.dumps(state, indent=1))

    if old is not None and old != fees:
        changes = [
            f"{label}: {old.get(label, 'none')} -> {fees.get(label, 'none')}"
            for label in sorted(set(old) | set(fees))
            if old.get(label) != fees.get(label)
        ]
        notify(f"{name} adoption fees changed", "\n".join(changes), shelter["fees_page"])
        print(f"{now} {name}: fees changed: {'; '.join(changes)}")
    return fees


def main():
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    state = load_state()
    sync_wanted()
    wanted = load_wanted()
    listed = {}
    current = {}

    for shelter in SHELTERS:
        key, name = shelter["key"], shelter["name"]
        fees = check_fees(shelter, state, now) if "fees" in shelter else {}
        try:
            dogs = shelter["fetch"](shelter)
        except Exception as e:
            print(f"{now} {name}: fetch failed: {e}", file=sys.stderr)
            listed[name] = f"site down ({getattr(e, 'code', None) or type(e).__name__})"
            continue
        if not dogs:
            # Page layout changed or empty response; don't clobber state.
            print(f"{now} {name}: no dogs parsed; skipping", file=sys.stderr)
            listed[name] = "no dogs found on page"
            continue
        listed[name] = len(dogs)

        first_run = key not in state
        seen = state.setdefault(key, {})
        new = {k: v for k, v in dogs.items() if k not in seen}
        if "details" in shelter and not first_run:
            read_details(shelter, dogs, new, now)
        for d in new.values():
            d.setdefault("fee", shelter["fee_for"](d, fees) if "fee_for" in shelter else "")
        remember(seen, dogs)
        current[key] = dogs
        STATE.write_text(json.dumps(state, indent=1))

        if first_run:
            print(f"{now} {name}: baseline saved: {len(dogs)} dogs")
            continue

        with LOG.open("a") as f:
            for d in new.values():
                f.write(f"{now}\t{name}\t{d['name']}\t{d['age']}\t{d['breed']}\t{d['url']}\n")

        matches = {k: d for k, d in new.items() if not wanted or is_wanted(d, wanted, shelter)}
        if matches:
            title = f"{len(matches)} new dog{'s' if len(matches) > 1 else ''} at {name}"
            listing = next(iter(matches.values()))["url"] if len(matches) == 1 else shelter["page"]
            link = app_link([f"{key}:{k}" for k in matches])
            notify(title, "\n".join(map(describe, matches.values())), link, listing=listing)
        print(f"{now} {name}: {len(dogs)} listed, {len(new)} new")

    refresh_details(current, state, now)
    announce_wanted(wanted, current, state, resend=os.environ.get("RESEND") == "true")
    STATE.write_text(json.dumps(state, indent=1))

    try:
        export_app(current, now)
    except Exception as e:  # never let the web page stop the alerts
        print(f"{now} app export failed: {e}", file=sys.stderr)

    if os.environ.get("HEARTBEAT") == "true":
        cutoff = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d %H:%M")
        lines = LOG.read_text().splitlines() if LOG.exists() else []
        found = sum(1 for line in lines if line[:16] >= cutoff)
        total = sum(c for c in listed.values() if isinstance(c, int))
        down = "".join(f" {n}: {c}." for n, c in listed.items() if not isinstance(c, int))
        notify(
            "Still watching",
            f"{total} dogs at {len(listed)} shelters, {found} new in the last 24 hours.{down}",
            APP_URL,
            priority="low",
        )


if __name__ == "__main__":
    main()
