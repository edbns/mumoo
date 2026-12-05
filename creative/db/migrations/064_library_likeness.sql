-- The SigLIP embedding as a pgvector too, written with it, so working out look-alikes (063) compares stored vectors instead of
-- converting every row's array on each comparison.
alter table library_items add column if not exists likeness vector;
update library_items set likeness = embedding::vector where embedding is not null and likeness is null;
