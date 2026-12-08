BEGIN;
SET LOCAL lock_timeout='5s';
CREATE UNIQUE INDEX business_customer_invoice_order_issuer_idx ON public.business_invoices(order_id,issuer_gstin) WHERE kind='customer';
CREATE TABLE public.business_invoice_artifacts (
  invoice_id uuid PRIMARY KEY REFERENCES public.business_invoices(id),
  pdf_bytes bytea NOT NULL CHECK (octet_length(pdf_bytes) BETWEEN 5 AND 10485760 AND substring(pdf_bytes FROM 1 FOR 5)=decode('255044462d','hex')),
  pdf_sha256 text NOT NULL CHECK (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER business_invoice_artifact_immutable BEFORE UPDATE OR DELETE ON public.business_invoice_artifacts
  FOR EACH ROW EXECUTE FUNCTION public.reject_business_audit_change();
REVOKE ALL ON public.business_invoice_artifacts FROM PUBLIC;
COMMIT;
