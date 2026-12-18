-- Manual emergency stop after reverting P6 code. Keep all evidence and identity records.
BEGIN;
SET LOCAL lock_timeout='3s';
DROP TRIGGER IF EXISTS wa_measure_message ON public.wa_messages;
DROP TRIGGER IF EXISTS wa_measure_session ON public.wa_conversations;
DROP TRIGGER IF EXISTS wa_measure_order ON public.wa_checkouts;
DROP TRIGGER IF EXISTS wa_measure_completion ON public.orders;
DROP TRIGGER IF EXISTS wa_measure_refund ON public.order_gateway_refunds;
DROP FUNCTION IF EXISTS public.wa_capture_usage();
COMMIT;
-- Do not run 11 again against preserved tables. Reconcile usage and restore triggers under DBA review.
