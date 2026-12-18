-- Own-leave users can now add and change their own leave (modification #406). Wording only.
UPDATE permissions
SET description = 'Leave planner: see your own leave, and add or change your own planned leave'
WHERE code = 'leave_planner.self';
