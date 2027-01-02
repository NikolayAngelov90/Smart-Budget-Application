-- The end-of-month forecast, old method against the proposed one (2026-12-24): the same rules as
-- scripts/local-only/forecast-backtest.mjs, in SQL, so production can be scored READ-ONLY and
-- return AGGREGATES ONLY (no row, no person, no category leaves the database).
--
-- OLD: a category with spending so far: spent / day × days in the month; none so far: 0.
-- NEW: with history (expenses in the category in the 3 months before): spent + the average of
--      what was spent in it AFTER this day in those 3 months (a month with none counts as 0);
--      without history: spent / day × days only with 3 or more days of expenses so far, else spent.
-- VARIANT B: as NEW, but history = expenses in at least 2 of the 3 months before.
-- VARIANT C: as B, but a BILL (in each of the 3 months before 1 or 2 payments, and every monthly
--      total within ±20% of their average) forecasts greatest(spent, that average).
-- VARIANT C2: as C, but an UNPAID bill is expected only until 7 days after the latest day of the
--      month it was paid on in the 3 months before; after that it follows B.
-- VARIANT C3 (Niki, 2027-01-01): as C2, but a bill with already as many payments this month as the
--      highest count in any of the 3 months before is COMPLETE: its forecast is what was spent.
-- VARIANT C4 (Niki, 2027-01-02, the one in the app): as C3, but complete only when at least 80%
--      of the usual monthly total is spent too.
-- bill_rows / complete_rows / c4_differs: how many scored category-months were a bill, a complete
--      one, and one the two forecast differently (by more than a cent).
-- Scored at days 5, 15, 25 of every complete month with 3 months of the person's history before
-- it, on converted amounts (rows still waiting for conversion left out, as the forecast does).
begin transaction read only;
with tx as (
  -- @source: the expenses (replaced by synthetic VALUES when the SQL is checked locally)
  select user_id::text as u, category_id::text as c, date as d, base_amount::numeric as a
  from public.transactions
  where type = 'expense' and base_amount is not null
    and date < date_trunc('month', current_date)::date
),
person_first as (select u, date_trunc('month', min(d))::date as f from tx group by u),
person_months as (select distinct u, date_trunc('month', d)::date as m from tx),
scored as (
  select pm.u, pm.m from person_months pm join person_first pf using (u)
  where pm.m >= (pf.f + interval '3 months')::date
),
person_categories as (select distinct u, c from tx),
cat_months as (
  select u, c, date_trunc('month', d)::date as m, count(*) as n, sum(a) as t from tx group by 1, 2, 3
),
grid as (
  select s.u, s.m, pc.c, dd,
         extract(day from (s.m + interval '1 month - 1 day'))::int as dim
  from scored s
  join person_categories pc on pc.u = s.u
  cross join unnest(array[5, 15, 25]) as dd
),
calc as (
  select g.*,
    coalesce((select sum(a) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= g.m and tx.d < (g.m + interval '1 month')::date), 0) as actual,
    coalesce((select sum(a) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= g.m and tx.d <= g.m + (g.dd - 1)), 0) as spent,
    (select count(distinct tx.d) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= g.m and tx.d <= g.m + (g.dd - 1)) as spent_days,
    (select count(*) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= g.m and tx.d <= g.m + (g.dd - 1)) as payments,
    (select max(cm.n) from cat_months cm where cm.u = g.u and cm.c = g.c
              and cm.m >= (g.m - interval '3 months')::date and cm.m < g.m) as most_payments,
    (select count(distinct date_trunc('month', tx.d)) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= (g.m - interval '3 months')::date and tx.d < g.m) as history_months,
    coalesce((select sum(a) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= (g.m - interval '3 months')::date and tx.d < g.m
              and extract(day from tx.d) > g.dd), 0) / 3.0 as after_avg,
    coalesce((select count(*) = 3 and max(cm.n) <= 2
                     and max(cm.t) <= 1.2 * avg(cm.t) and min(cm.t) >= 0.8 * avg(cm.t)
              from cat_months cm where cm.u = g.u and cm.c = g.c
              and cm.m >= (g.m - interval '3 months')::date and cm.m < g.m), false) as is_bill,
    (select max(extract(day from tx.d)) from tx where tx.u = g.u and tx.c = g.c
              and tx.d >= (g.m - interval '3 months')::date and tx.d < g.m) as last_day,
    coalesce((select sum(cm.t) from cat_months cm where cm.u = g.u and cm.c = g.c
              and cm.m >= (g.m - interval '3 months')::date and cm.m < g.m), 0) / 3.0 as usual
  from grid g
),
predicted as (
  select u, m, c, dd, actual,
    case when spent > 0 then spent / dd * dim else 0 end as old,
    case when history_months >= 1 then spent + after_avg
         when dd >= 5 and spent_days >= 3 then spent / dd * dim
         else spent end as neu,
    case when history_months >= 2 then spent + after_avg
         when dd >= 5 and spent_days >= 3 then spent / dd * dim
         else spent end as b,
    case when dd >= dim then spent
         when is_bill then greatest(spent, usual)
         when history_months >= 2 then spent + after_avg
         when dd >= 5 and spent_days >= 3 then spent / dd * dim
         else spent end as cc,
    case when dd >= dim then spent
         when is_bill and (spent > 0 or dd <= last_day + 7) then greatest(spent, usual)
         when history_months >= 2 then spent + after_avg
         when dd >= 5 and spent_days >= 3 then spent / dd * dim
         else spent end as c2,
    case when dd >= dim then spent
         when is_bill and payments >= most_payments then spent
         when is_bill and (spent > 0 or dd <= last_day + 7) then greatest(spent, usual)
         when history_months >= 2 then spent + after_avg
         when dd >= 5 and spent_days >= 3 then spent / dd * dim
         else spent end as c3,
    case when dd >= dim then spent
         when is_bill and payments >= most_payments and spent >= 0.8 * usual then spent
         when is_bill and (spent > 0 or dd <= last_day + 7) then greatest(spent, usual)
         when history_months >= 2 then spent + after_avg
         when dd >= 5 and spent_days >= 3 then spent / dd * dim
         else spent end as c4,
    is_bill, is_bill and payments >= most_payments and spent >= 0.8 * usual as complete
  from calc
),
scored_rows as (select * from predicted where not (actual = 0 and old = 0 and neu = 0 and b = 0 and cc = 0 and c2 = 0 and c3 = 0 and c4 = 0)),
person_totals as (
  select u, m, dd, sum(actual) as actual, sum(old) as old, sum(neu) as neu, sum(b) as b, sum(cc) as cc, sum(c2) as c2, sum(c3) as c3, sum(c4) as c4
  from scored_rows group by u, m, dd
)
select r.dd as day,
  count(*) as category_months,
  round(avg(abs(r.old - r.actual)), 2) as category_mae_old,
  round(avg(abs(r.neu - r.actual)), 2) as category_mae_new,
  round(percentile_cont(0.5) within group (order by abs(r.old - r.actual))::numeric, 2) as category_median_old,
  round(percentile_cont(0.5) within group (order by abs(r.neu - r.actual))::numeric, 2) as category_median_new,
  round(avg(abs(r.b - r.actual)), 2) as category_mae_b,
  round(percentile_cont(0.5) within group (order by abs(r.b - r.actual))::numeric, 2) as category_median_b,
  round(avg(abs(r.cc - r.actual)), 2) as category_mae_c,
  round(percentile_cont(0.5) within group (order by abs(r.cc - r.actual))::numeric, 2) as category_median_c,
  round(avg(abs(r.c2 - r.actual)), 2) as category_mae_c2,
  round(percentile_cont(0.5) within group (order by abs(r.c2 - r.actual))::numeric, 2) as category_median_c2,
  round(avg(abs(r.c3 - r.actual)), 2) as category_mae_c3,
  round(percentile_cont(0.5) within group (order by abs(r.c3 - r.actual))::numeric, 2) as category_median_c3,
  round(avg(abs(r.c4 - r.actual)), 2) as category_mae_c4,
  round(percentile_cont(0.5) within group (order by abs(r.c4 - r.actual))::numeric, 2) as category_median_c4,
  count(*) filter (where r.is_bill) as bill_rows,
  count(*) filter (where r.complete) as complete_rows,
  count(*) filter (where abs(r.c4 - r.c2) > 0.01) as c4_differs,
  (select count(*) from person_totals t where t.dd = r.dd) as person_months,
  (select round(avg(abs(t.old - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_old,
  (select round(avg(abs(t.neu - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_new,
  (select round(avg(abs(t.b - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_b,
  (select round(avg(abs(t.cc - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_c,
  (select round(avg(abs(t.c2 - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_c2,
  (select round(avg(abs(t.c3 - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_c3,
  (select round(avg(abs(t.c4 - t.actual)), 2) from person_totals t where t.dd = r.dd) as total_mae_c4,
  (select count(distinct u) from scored_rows) as people
from scored_rows r
group by r.dd
order by r.dd;
commit;
