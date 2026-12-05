-- Each library item's closest look-alikes by SigLIP likeness (netlify/lib/board-suggest.mjs NEAREST), most alike first, with how alike
-- each is. Worked out in the database (pgvector, from `likeness`: 064) when the item is read, and again for the items it is now closer to than their last
-- look-alike, so the admin listing reads no embeddings and compares no pairs. `near_at` says when they last changed.
create extension if not exists vector;
alter table library_items add column if not exists near uuid[];
alter table library_items add column if not exists near_like real[];
alter table library_items add column if not exists near_at timestamptz;
