# Coach marketplace: price list, favorites, filters, availability

How athletes find and compare coaches, and the rules behind it. Everything here is
informative: there are no payments, no price-based booking and no charging in the app.

## Price list (`CoachService`)

A coach keeps up to 30 services. Each one has:
- a category: `individual`, `group`, `package`, `online_coaching`, `training_plan`,
  `nutrition_plan`, `combo` or `custom`;
- a name and a description;
- a price type: `fixed`, `from` (a starting price) or `on_request` (no amount);
- RSD (the default) or EUR, as a `Decimal` amount;
- a billing period: `per_session`, `per_package`, `weekly`, `monthly` or `one_time`;
- optionally a length in minutes and a number of sessions;
- a free-consultation flag, visibility and position.

The public price list is separate from `scheduling.SessionPackage`, which counts the
sessions one client already paid for (outside the app). The two are never linked.

**Database rules** (CHECK constraints; a CHECK passes on NULL, so non-NULL is spelled out):
- `fixed` and `from` have a non-NULL amount, `0 < price <= 10,000,000`;
- `on_request` has no amount;
- category, currency and billing period are valid values, and the name is not empty;
- length is 5–600 minutes and sessions are 1–500;
- a `package` has at least 2 sessions, and `per_package` billing has a session count.

**API** (coach only; another coach gets 404, an athlete 403):
- `GET` and `POST /api/coach/services/`: the coach's own list, hidden services included.
  Create is idempotent with a client-made id. Another coach's id gives 400.
- `PUT` and `DELETE /api/coach/services/<id>/`: full update (never the position), delete.
- `PUT /api/coach/services/order/ {ids}`: must name every service exactly once.

**Concurrency.** Every change to one coach's list first takes
`SELECT ... FOR NO KEY UPDATE` on the coach's user row. Add, edit, delete and reorder
therefore run one after another. `NO KEY` matters because Django's PostgreSQL foreign keys
are `DEFERRABLE INITIALLY DEFERRED`: their `KEY SHARE` check runs at commit and would
deadlock with a plain `FOR UPDATE`. Race tests are in
`coaching/tests/test_services_concurrency.py`.

**Comparable prices.** Amounts are compared only within one group: the same category,
billing period and currency. There is no currency conversion.
- `pricing.prices` lists the lowest price of every group.
- `pricing.starting` is the group of the coach's first priced service, in the coach's own
  order, so the coach decides what leads.
- The card names the starting price's category and unit, e.g.
  "Individualni trening · od 2.500 RSD / trening".
- "From" is shown when the price is a starting price or the lowest of several in its group.

Hidden services never appear publicly, nor in any starting price.

## Availability (`CoachProfile.availability`)

The states are `open`, `limited` (with optional places left, 1–50), `waitlist` and
`closed`, plus a note of up to 140 characters. This is not a calendar of free slots: the
existing scheduling keeps that role.

- `accepting_clients` stays for older apps. A CHECK keeps it equal to
  `availability != 'closed'`.
- During migration-first deployment, a PostgreSQL trigger also maps legacy flag-only database writes before the CHECK runs; this preserves compatibility with the old API and rollback.
- A PUT carrying only the old flag maps `false` to closed, and `true` to open, unless the
  coach is already limited or on a waiting list.
- Public requests are refused only when the coach is `closed`. A waiting list still takes
  requests and tells the athlete it may take a while.
- Private invitations (code, QR) work whatever the availability.

## Favorite coaches (`FavoriteCoach`)

- The (user, coach) pair is unique, saving yourself is not allowed, and there are at most
  100 per user.
- `PUT` and `DELETE /api/coach/favorites/<coach_id>/` are idempotent. Saving needs a listed
  coach; removing always works.
- `GET /api/coach/favorites/?q=&sort=added|name|rating` returns listed coaches only. A
  coach who leaves the directory drops out at once. His row stays, so he returns if he is
  listed again.
- No endpoint tells a coach who saved him. The athlete's export includes his favorites; the
  coach's export does not include them.

## Directory filters (`GET /api/coach/directory/`)

The list and the map call the same endpoint; the map adds `bbox`. All filters run in the
database before the 200-coach limit.

| Parameter | Meaning |
|---|---|
| `service=a,b` | Offers at least one visible service of these kinds. |
| `price_unit`, `currency` (default RSD) | Which prices compare. Required for `price_min`, `price_max` and price sorting. |
| `price_min`, `price_max` | A visible service of that unit, currency (and kinds, if given) has an amount in range. For a "from" price, its starting amount counts. |
| `free_consultation=1` | Some visible service offers it. |
| `accepting=1` | Not closed. |
| `favorites=1` | Only the athlete's favorites. |
| `sort=price_asc` / `sort=price_desc` | By the lowest matching price within the selected range. Coaches without one come last, never as "free". |

With a price filter, each card carries `matched_price`, the price that was compared.

**Indexes:** `coach_service_list_idx` (coach, visible, position) and
`coach_service_price_idx` (coach, billing period, currency, price).

**No query per coach:**
- services are prefetched;
- the picture version is an annotation;
- favorites are an `EXISTS`;
- the profile comes through `select_related`.

## Public profile and sharing

A listed coach's profile can be opened without an account, from a link the coach (or anyone)
shares.

| URL | What |
|---|---|
| `/t/<coach_id>` (web app) | The short link people share. Vercel sends it to the API's share page. |
| `GET /api/public/coaches/<id>/share/` | A small HTML page with Open Graph and Twitter tags (name, city, start of the bio, picture), `noindex`, then an instant redirect to `/treneri/<id>`. |
| `GET /api/public/coaches/<id>/` | The public card, the visible price list and up to 10 visible reviews. |
| `GET /api/public/coaches/<id>/photo/` | The picture, only while the coach is listed. |

**What is public.** Exactly what the directory card shows:
- name, picture, bio, experience, work mode and specialties;
- qualifications (self-reported);
- gym and city, and the separately chosen public venue pin;
- rating, availability and visible services.

**What is never public:**
- the email, the street address, clients, programs and favorites;
- the name of a review's author: public reviews are anonymous;
- a coach without a display name shows as "Trener", because `display_name()` would fall back to
  the start of the email address.

**Unlisted means gone.** All three endpoints return 404 as soon as the coach is no longer
listed, inactive or unfinished. Responses are `Cache-Control: no-store`, so no copy outlives it.

**Never connects.** Opening a profile does not create a request or a collaboration. Without an
account, the page offers sign-up or login and remembers the profile in `localStorage` for 24
hours (`pomak.pendingCoach`). After onboarding the person lands back on the profile. A pending
private invitation (QR or code) takes precedence and the remembered profile is dropped.

**Rate limit.**
- 60 requests per address per minute across the three endpoints.
- Counted in the same PostgreSQL buckets as the auth throttle (`AuthThrottleBucket`, its own
  key prefix), because an in-memory count would be per serverless instance. The daily cron
  removes old buckets.
- Distributed scraping still needs the Vercel firewall.

**Share options** (`ShareProfile.tsx`):
- the system share sheet (Android app, or a browser that has one);
- WhatsApp (`wa.me`), Viber (`viber://forward`) and SMS (`sms:?&body=`);
- Instagram: there is no web link that pre-fills a message, so the link is copied and the
  person pastes it;
- copy link.

Coaches find "Podeli svoj javni profil" in their profile while they are listed.

**Android.** A shared link opens in the browser. App Links (opening straight in the app) need
release signing and `assetlinks.json` (#114), so they are not part of this.

`PUBLIC_WEB_URL` (backend env, default `https://pomak-web.vercel.app`) is the origin used in the
preview tags.

## Comparing coaches

`GET /api/coach/compare/?ids=a,b[,c][&lat=&lon=]`:
- needs an account and returns listed coaches only, in the order asked, each with the visible
  price list;
- coaches no longer listed (and the athlete himself) are left out, and `missing` counts them;
- 2 or 3 distinct ids are required, otherwise 400.

The selection (at most 3) is kept per account in `localStorage` (`pomak.compare.<user_id>`).
- It is never sent anywhere except as this query.
- Logging in as someone else shows that account's own list.

The screen (`/treneri/uporedi`):
- shows the coaches side by side in two or three columns, phone first;
- has rows for availability, rating, starting price, services, free consultation, experience,
  work mode, place, specialties and qualifications;
- shows "Nije navedeno" where a coach entered nothing.

There is no score, ranking or AI summary.

## Profile statistics (`CoachStat`)

A coach sees how people find him: in his profile ("Statistika profila", 7 or 30 days, with
the change against the period before) and as one line on the coach home.

**What is counted:**

| Kind | When |
|---|---|
| `view` | His profile opens: in the app (`/api/coach/directory/<id>/?src=`) or without an account (`/api/public/coaches/<id>/`). |
| `favorite` | An athlete saves him. |
| `compare` | He is part of a comparison. |
| `request` | A collaboration request is sent. |
| `accepted` | He accepts a request. |

**Where views come from** (`src`): `list`, `map`, `favorites`, `compare`, `link`, `qr`,
`other`. The app adds it to the profile links. The shared link's server page sends people to
`?src=link`. An unknown value counts as `other`. The view after login (`src=resume`) is not
counted again, because the link already was.

**Privacy:**
- Only daily totals are kept (coach, day, kind, source, count), for about 13 months.
- Each person counts once a day per coach and kind. For that, `CoachStatSeen` keeps an HMAC of
  "account or address + day" with the server secret, never the account or the address, and the
  daily cron deletes it after two days.
- No endpoint says who looked, saved or compared.
- A coach never counts on his own profile.
- The coach's export includes his daily totals.

**Robustness:**
- Counting runs in its own savepoint, as one `INSERT ... ON CONFLICT` statement for any number
  of coaches. A comparison of three costs the same queries as two.
- A counting failure is logged and never breaks the page it belongs to.

`GET /api/coach/stats/?days=7|30` (coaches only) returns:
- `totals` and `previous`;
- `sources` (views per source);
- `views_by_day`.

## Advertising material and introductory offers

**Story and poster** (`MarketingKit.tsx`, `marketingImage.ts`):
- In his profile ("Materijal za reklamu"), a listed coach makes two pictures on the phone:
  - an Instagram story, 1080×1920, dark;
  - an A4 poster, 1240×1754 at 150 dpi, light.
- Both show:
  - his picture (or initials), name, specialties and place;
  - rating, starting price and a running introductory offer;
  - a QR code to his public profile.
- The pictures are drawn on a canvas with the app's font. Nothing is uploaded, and they hold
  only what the public profile already shows.
- They are saved or shared with `saveFile`: a download on the web, the share sheet in the
  Android app.

**QR source.**
- The story's code opens `/t/<id>`, counted as `link`.
- The poster's code opens `/t/<id>/qr`, counted as `qr`:
  - Vercel rewrites it to `/api/public/coaches/<id>/share/?src=qr`;
  - the share page sends people on with `?src=qr`;
  - the app also routes `/t/<id>/qr` itself.
- A code read with a phone was checked to decode to these addresses.

**Introductory offer** (`CoachService.intro_offer`, `intro_offer_until`):
- The coach's own words, at most 60 characters ("Prvi mesec −20%"), and an optional last day,
  today up to a year ahead.
- Informative like every price: the app takes no payment.
- A CHECK keeps a date only together with an offer.
- Others see an offer only while it runs:
  - the price list shows it as a badge;
  - the card shows "Uvodna ponuda" (`pricing.intro_offer`).
- The coach also sees an expired one (`intro_offer_active: false`), to renew it.
- The fields have no defaults in the API, so an older app that edits a service without them
  keeps the offer.

## Client results on a coach's profile (`Transformation`)

A client's result shows on his coach's profile only with the client's consent:
- **Who may share.** Only after a confirmed collaboration of at least 14 days (the same rule
  as reviews), from Coach tab › Deljenje.
- **What the client chooses:**
  - weight or waist;
  - whether his first name shows (otherwise "Klijent");
  - optionally a before and an after picture of his own.
- **Withdrawing.** Possible at any time, also after the collaboration ended. It deletes the row,
  and the result and pictures leave the profile at once.

**The numbers are not typed by anyone.**
- The server takes the client's last measurement on or before the collaboration started (or the
  first after), and the latest, at least 14 days apart.
- The coach only chooses which results his profile features, at most 6.

**Who sees what:**
| Viewer | Shown |
|---|---|
| Without an account (public link) | the change, how long, the first name if allowed. No pictures. |
| Signed in | the same plus before and after pictures, if the client shared both |
| With at least 5 shared weight results | also the average change and length |

**Pictures.**
- `GET /api/coach/transformations/<id>/photo/<before|after>/` serves a picture only while the
  result is featured on a listed coach's profile, or to the client and the coach themselves.
- Deleting a progress picture takes the pictures off the result.

**API:**
- `GET`, `PUT` and `DELETE /api/coach/transformation/?coach=<id>`: the client's consent.
- `GET /api/coach/transformations/` and `PATCH /api/coach/transformations/<id>/ {featured}`:
  the coach's side.
- Profiles carry `results: {items, summary}`.

Both the client's and the coach's export include the results.

## "Pomozi mi da izaberem" (coach match)
Three questions, one at a time:
- the goal (weight loss, muscle, strength, general fitness, a start, recovery after an injury, or
  something else);
- how to train (in person, online, or either);
- a budget: per session in person, monthly online.

**The answers become the directory's existing filters** (`matchModel.ts`):
- only coaches taking clients;
- the nearest first for in-person training;
- a price limit within one unit and currency only. With "either" there is no common unit, so the
  budget question is skipped.

**Results:** a card offers to compare the first two or three (the existing comparison), to change
the answers, or to show all coaches.

**Where it starts:** the list (when no filter is set), and a link on the Coach tab that opens it
(`/treneri?izbor=1`).
