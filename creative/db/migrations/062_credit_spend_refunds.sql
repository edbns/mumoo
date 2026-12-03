-- A video that failed, or was taken back before it started, gives its credit back: the spend is marked with when, instead of
-- deleted, so the person's credit usage shows what was spent and what came back. Only a spend not given back counts.
alter table credit_spends add column if not exists refunded_at timestamptz;
drop index if exists credit_spends_one_free;
create unique index if not exists credit_spends_one_free on credit_spends (user_id) where free and refunded_at is null;
create index if not exists credit_spends_user_created on credit_spends (user_id, created_at desc);
