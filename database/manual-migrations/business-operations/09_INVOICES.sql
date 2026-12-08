BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.business_invoice_series_authorizations (
  issuer_gstin text NOT NULL, financial_year integer NOT NULL CHECK (financial_year>=2017),
  series text NOT NULL CHECK (series ~ '^[A-Z0-9]{1,5}$'),
  approval_reference text NOT NULL, PRIMARY KEY(issuer_gstin,financial_year,series)
);
CREATE TABLE public.business_invoice_series (
  issuer_gstin text NOT NULL,
  financial_year integer NOT NULL CHECK (financial_year >= 2017),
  series text NOT NULL CHECK (series ~ '^[A-Z0-9]{1,5}$'),
  last_number integer NOT NULL CHECK (last_number BETWEEN 1 AND 999999),
  PRIMARY KEY (issuer_gstin,financial_year,series),
  FOREIGN KEY(issuer_gstin,financial_year,series) REFERENCES public.business_invoice_series_authorizations(issuer_gstin,financial_year,series)
);
CREATE TABLE public.business_invoices (
  id uuid PRIMARY KEY,
  order_id varchar NOT NULL REFERENCES public.orders(id),
  kind text NOT NULL CHECK (kind IN ('customer','commission','credit','debit')),
  source_key text NOT NULL UNIQUE,
  original_id uuid REFERENCES public.business_invoices(id),
  issuer_gstin text NOT NULL,
  financial_year integer,
  invoice_number text CHECK (invoice_number ~ '^[A-Z0-9/-]{1,16}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  prepared_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  issued_by text,
  issued_at timestamptz,
  CHECK ((kind IN ('credit','debit'))=(original_id IS NOT NULL)),
  CHECK ((issued_at IS NULL AND issued_by IS NULL AND invoice_number IS NULL AND financial_year IS NULL) OR
    (issued_at IS NOT NULL AND issued_by IS NOT NULL AND issued_by<>prepared_by AND invoice_number IS NOT NULL AND financial_year IS NOT NULL)),
  UNIQUE (issuer_gstin, financial_year, invoice_number)
);
CREATE INDEX business_invoice_order_idx ON public.business_invoices(order_id,issued_at);
CREATE TABLE public.business_finance_exceptions (
  area text NOT NULL CHECK (area IN ('invoice','gst','settlement')),
  source_key text NOT NULL,
  code text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(area,source_key,code)
);
CREATE FUNCTION public.guard_business_invoice_issue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invoice history is retained' USING ERRCODE='23514'; END IF;
  IF OLD.issued_at IS NOT NULL OR NEW.issued_at IS NULL OR
    (to_jsonb(NEW)-'issued_at'-'issued_by'-'invoice_number'-'financial_year') IS DISTINCT FROM
    (to_jsonb(OLD)-'issued_at'-'issued_by'-'invoice_number'-'financial_year') THEN
    RAISE EXCEPTION 'Invoice snapshots are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER business_invoice_immutable BEFORE UPDATE OR DELETE ON public.business_invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_invoice_issue();
REVOKE ALL ON public.business_invoice_series_authorizations,public.business_invoice_series,public.business_invoices,public.business_finance_exceptions FROM PUBLIC;
COMMIT;
