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
