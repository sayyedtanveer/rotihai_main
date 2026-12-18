-- Expect smallint, NO, default 1 and a validated constraint permitting 1 and 2.
SELECT c.data_type, c.is_nullable, c.column_default, k.convalidated,
       pg_get_constraintdef(k.oid) AS allowed_versions
FROM information_schema.columns c
LEFT JOIN pg_constraint k ON k.conrelid = 'public.chef_push_devices'::regclass
 AND k.conname = 'chef_push_devices_alarm_channel_version_check'
WHERE c.table_schema = 'public' AND c.table_name = 'chef_push_devices'
  AND c.column_name = 'alarm_channel_version';
SELECT alarm_channel_version, count(*) FROM public.chef_push_devices GROUP BY 1;
