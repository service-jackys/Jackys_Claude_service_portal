-- Modification #402: link two tasks that are related. Additive only. A link is a relation, nothing more:
-- both tasks keep their own owner, status, dates, progress and remarks, and no existing task row is rewritten
-- except to record who created it (existing tasks are marked as created by their owner).

-- 1. Who created a task, and who assigned it to its owner when a link handed it over.
ALTER TABLE roi_tasks
  ADD COLUMN IF NOT EXISTS created_by_profile_id bigint REFERENCES profiles (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_by_profile_id bigint REFERENCES profiles (id) ON DELETE SET NULL;

UPDATE roi_tasks SET created_by_profile_id = owner_profile_id WHERE created_by_profile_id IS NULL;

-- 2. The links. One row per pair, stored low id first so a pair can only exist once.
CREATE TABLE IF NOT EXISTS roi_task_links (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_low bigint NOT NULL REFERENCES roi_tasks (id) ON DELETE CASCADE,
  task_high bigint NOT NULL REFERENCES roi_tasks (id) ON DELETE CASCADE,
  linked_by bigint REFERENCES profiles (id) ON DELETE SET NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT roi_task_links_order_check CHECK (task_low < task_high),
  CONSTRAINT roi_task_links_pair_unique UNIQUE (task_low, task_high)
);
CREATE INDEX IF NOT EXISTS roi_task_links_high_idx ON roi_task_links (task_high);
