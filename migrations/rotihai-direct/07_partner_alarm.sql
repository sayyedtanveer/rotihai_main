-- Owner-run additive change. Existing devices keep the original notification channel.
-- Roll back by reverting the app/server feature and leaving this column unused.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.chef_push_devices
  ADD COLUMN IF NOT EXISTS alarm_channel_version smallint NOT NULL DEFAULT 1
  CONSTRAINT chef_push_devices_alarm_channel_version_check CHECK (alarm_channel_version IN (1,2));
COMMIT;
