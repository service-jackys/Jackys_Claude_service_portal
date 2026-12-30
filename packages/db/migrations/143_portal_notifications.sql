-- Portal notifications (modification #467): what each person cleared from the bell, and which
-- desktop pop-ups have already been sent to them.
CREATE TABLE notification_dismissals (
  profile_id bigint NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  item_id text NOT NULL,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, item_id)
);
CREATE TABLE notification_push_primed (
  profile_id bigint PRIMARY KEY REFERENCES profiles (id) ON DELETE CASCADE,
  primed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification_push_sent (
  profile_id bigint NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
  item_id text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, item_id)
);
