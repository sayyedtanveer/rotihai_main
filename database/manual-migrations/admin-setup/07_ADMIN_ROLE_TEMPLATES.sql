-- Manual upgrade after 04_ADMIN_RBAC.sql. Keep existing assignments and saved permissions.
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(hashtextextended('rotihai.admin.access', 0));
ALTER TABLE public.admin_access_roles ALTER COLUMN id DROP DEFAULT, ALTER COLUMN id TYPE text USING id::text, ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
INSERT INTO public.admin_access_roles(id,name,description,permissions) VALUES
('admin', 'Admin', 'Daily platform administration, including Partner and Rider onboarding.', ARRAY['dashboard.view', 'reports.view', 'payments.view', 'orders.view', 'partners.view', 'customers.view', 'riders.view', 'delivery.view', 'notifications.view', 'onboarding.view', 'agreements.view', 'analytics.view', 'orders.manage', 'subscriptions.manage', 'subscriptions.view', 'catalog.create', 'catalog.view', 'catalog.edit', 'marketing.edit', 'marketing.view', 'onboarding.create', 'onboarding.review', 'onboarding.invite', 'onboarding.read_evidence', 'onboarding.approve', 'onboarding.moderate', 'agreements.prepare', 'agreements.approve', 'agreements.publish']),
('operations-manager', 'Operations Manager', 'Oversee onboarding, orders and delivery operations.', ARRAY['dashboard.view', 'reports.view', 'partners.view', 'riders.view', 'delivery.view', 'onboarding.view', 'orders.manage', 'orders.view', 'subscriptions.manage', 'subscriptions.view', 'onboarding.review']),
('partner-manager', 'Partner Manager', 'Manage Partner records and prepare onboarding applications.', ARRAY['partners.create', 'partners.view', 'partners.edit', 'onboarding.create', 'onboarding.view', 'onboarding.invite', 'onboarding.moderate']),
('rider-manager', 'Rider Manager', 'Manage Rider records and prepare onboarding applications.', ARRAY['riders.create', 'riders.view', 'riders.edit', 'onboarding.create', 'onboarding.view', 'onboarding.invite']),
('compliance-officer', 'Compliance Officer', 'Review compliance submissions and supporting evidence.', ARRAY['onboarding.review', 'onboarding.view', 'onboarding.read_evidence', 'agreements.view']),
('finance-manager', 'Finance Manager', 'Review Finance records and prepare eligible documents and settlements.', ARRAY['finance.prepare', 'finance.view', 'payments.view', 'orders.view', 'reports.view']),
('support-executive', 'Customer Support Executive', 'Assist customers with orders and subscriptions.', ARRAY['orders.view', 'subscriptions.view', 'customers.view']),
('order-delivery-executive', 'Order & Delivery Executive', 'Manage live orders, dispatch and delivery exceptions.', ARRAY['orders.manage', 'orders.view', 'riders.view', 'partners.view']),
('catalog-manager', 'Catalog & Content Manager', 'Maintain products, categories and proposed Partner menus.', ARRAY['catalog.create', 'catalog.view', 'catalog.edit', 'onboarding.moderate', 'onboarding.view']),
('marketing-manager', 'Marketing Manager', 'Manage offers, referrals and promotional banners.', ARRAY['marketing.create', 'marketing.view', 'marketing.edit', 'analytics.view']),
('auditor', 'Auditor', 'Read operational reports and authorized Finance records.', ARRAY['dashboard.view', 'reports.view', 'finance.view', 'access.audit'])
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.admin_access_roles(id,name,description,permissions) VALUES ('355d0612-e9fe-41b9-950b-62840b922c02','Agreement Approver', 'View and independently approve submitted onboarding agreements.', ARRAY['agreements.view', 'agreements.approve']) ON CONFLICT DO NOTHING;
COMMIT;
