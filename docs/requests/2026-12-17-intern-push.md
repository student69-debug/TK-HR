# Request note for the Student Life team: student teachers may register a TK HR push device (17 Dec 2026)

**Asked by the school's user (owner of TK HR), 17 Dec 2026:** student teachers (role `intern`) should receive TK HR notifications (leave decisions, back-dated check-in decisions, signed department help).

**Changed (migration `hr_push_intern`, TK-HR/db/migrations/20261217160000_hr_push_intern.sql):** `public.push_subscribe` patched in place with a checked replace, two lines only:

1. `r in ('pending', 'intern')` → `r = 'pending' or (r = 'intern' and not (p_app = 'hr' and <an active hr_interns row is linked to auth.uid()>))`
2. the `p_app = 'hr'` staff check also lets `r = 'intern'` through.

Nothing else changed: role `intern` is still refused for `life`, `academic` and `hub`; pending is still refused everywhere.

**If you re-create `push_subscribe` from an older file, please keep these two lines.** Check: TK-HR/db/checks/check_hr_push_intern.sql (9 PASS, rolled back).
