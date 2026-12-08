-- Optional manual upgrade after 07. Review the target and affected Admin assignments first.
-- Only the original, untouched Admin seed is eligible. Change customized roles in Permission Matrix.
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(hashtextextended('rotihai.admin.access', 0));

WITH original AS (
  SELECT id, name, description, permissions, revision
  FROM public.admin_access_roles
  WHERE id::text = 'admin'
    AND revision = 1
    AND active
    AND name = 'Admin'
    AND description = 'Daily platform administration and operational oversight.'
    AND permissions = ARRAY[
      'dashboard.view', 'reports.view', 'payments.view', 'orders.view', 'partners.view',
      'customers.view', 'riders.view', 'delivery.view', 'notifications.view', 'onboarding.view',
      'agreements.view', 'analytics.view', 'orders.manage', 'subscriptions.manage', 'subscriptions.view',
      'catalog.create', 'catalog.view', 'catalog.edit', 'marketing.edit', 'marketing.view'
    ]::text[]
), changed AS (
  UPDATE public.admin_access_roles role
  SET description = 'Daily platform administration, including Partner and Rider onboarding.',
      permissions = original.permissions || ARRAY[
        'onboarding.create', 'onboarding.review', 'onboarding.invite',
        'onboarding.read_evidence', 'onboarding.approve', 'onboarding.moderate',
        'agreements.prepare', 'agreements.approve', 'agreements.publish'
      ]::text[],
      revision = original.revision + 1
  FROM original
  WHERE role.id = original.id AND role.revision = original.revision
  RETURNING role.id, role.name, to_jsonb(original) AS before_state, to_jsonb(role) AS after_state
)
INSERT INTO public.admin_access_events
  (actor_name, target_id, target_name, action, reason, before_state, after_state)
SELECT session_user, id::text, name, 'role_updated', 'Apply approved initial Admin onboarding permissions to the original role template.',
  before_state, after_state
FROM changed;

SELECT id, name, revision, permissions
FROM public.admin_access_roles WHERE id::text = 'admin';
COMMIT;
