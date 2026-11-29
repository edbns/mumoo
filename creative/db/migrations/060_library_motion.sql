-- How much a library clip moves (prepare-media's `motion_from`: the mean change from one frame to the next, its cuts left out).
-- The shelf prefers the clips that move most when a sung line names what several show. Null for a photo, or a clip not measured yet.
alter table library_items add column if not exists motion real;
