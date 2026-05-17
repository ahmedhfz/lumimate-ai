-- Seed the fixed 20-level rank ladder.

insert into public.ranks (level, name, min_xp, icon_url, description)
values
  (1, 'Rank 1', 0, '/assets/rank/rank-1.svg', 'Starting rank.'),
  (2, 'Rank 2', 100, '/assets/rank/rank-2.svg', 'Early momentum.'),
  (3, 'Rank 3', 250, '/assets/rank/rank-3.svg', 'Building consistency.'),
  (4, 'Rank 4', 450, '/assets/rank/rank-4.svg', 'Steady progress.'),
  (5, 'Rank 5', 700, '/assets/rank/rank-5.svg', 'Reliable rhythm.'),
  (6, 'Rank 6', 1000, '/assets/rank/rank-6.svg', 'Focused routine.'),
  (7, 'Rank 7', 1400, '/assets/rank/rank-7.svg', 'Strong follow-through.'),
  (8, 'Rank 8', 1900, '/assets/rank/rank-8.svg', 'High consistency.'),
  (9, 'Rank 9', 2500, '/assets/rank/rank-9.svg', 'Deepening discipline.'),
  (10, 'Rank 10', 3200, '/assets/rank/rank-10.svg', 'Balanced momentum.'),
  (11, 'Rank 11', 4000, '/assets/rank/rank-11.svg', 'Advanced focus.'),
  (12, 'Rank 12', 4900, '/assets/rank/rank-12.svg', 'Resilient progress.'),
  (13, 'Rank 13', 5900, '/assets/rank/rank-13.svg', 'Durable routine.'),
  (14, 'Rank 14', 7000, '/assets/rank/rank-14.svg', 'High-performing rhythm.'),
  (15, 'Rank 15', 8200, '/assets/rank/rank-15.svg', 'Long-term consistency.'),
  (16, 'Rank 16', 9500, '/assets/rank/rank-16.svg', 'Expert momentum.'),
  (17, 'Rank 17', 10900, '/assets/rank/rank-17.svg', 'Deep mastery.'),
  (18, 'Rank 18', 12400, '/assets/rank/rank-18.svg', 'Elite consistency.'),
  (19, 'Rank 19', 14000, '/assets/rank/rank-19.svg', 'Peak discipline.'),
  (20, 'Rank 20', 15700, '/assets/rank/rank-20.svg', 'Highest rank.')
on conflict (level) do update
set
  name = excluded.name,
  min_xp = excluded.min_xp,
  icon_url = excluded.icon_url,
  description = excluded.description;
