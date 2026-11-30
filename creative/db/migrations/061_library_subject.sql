-- What a library picture mainly shows and how it was shot (netlify/lib/subjects.mjs), so the Director mixes a reel by them. Read by the
-- reader on our worker and checked by SigLIP (`subject_agrees`: false when SigLIP does not see what the reader named, shown to the admin).
-- Once the admin sets either one (`subject_set`), a later reading leaves both alone.
alter table library_items add column if not exists subject text;
alter table library_items add column if not exists angle text;
alter table library_items add column if not exists subject_agrees boolean;
alter table library_items add column if not exists subject_set boolean not null default false;
