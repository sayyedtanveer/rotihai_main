-- Manual QA proposal only. Never run from application startup.
BEGIN;
CREATE SCHEMA qa_presentation;
REVOKE ALL ON SCHEMA qa_presentation FROM PUBLIC;
CREATE TABLE qa_presentation.preferences (
  scope text NOT NULL CHECK (scope = 'qa'),
  feature text NOT NULL CHECK (feature = 'overview-help'),
  state text NOT NULL CHECK (state IN ('inherit','hide')),
  revision integer NOT NULL CHECK (revision > 0),
  actor text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('compact-review','restore-default')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,feature)
);
CREATE TABLE qa_presentation.history (
  scope text NOT NULL,
  feature text NOT NULL,
  revision integer NOT NULL,
  request_id uuid NOT NULL UNIQUE,
  old_state text NOT NULL CHECK (old_state IN ('inherit','hide')),
  new_state text NOT NULL CHECK (new_state IN ('inherit','hide')),
  actor text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('compact-review','restore-default')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,feature,revision),
  FOREIGN KEY(scope,feature) REFERENCES qa_presentation.preferences(scope,feature)
);
CREATE FUNCTION qa_presentation.reject_history_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Append-only history';
END;
$$;
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE OR TRUNCATE ON qa_presentation.history
FOR EACH STATEMENT EXECUTE FUNCTION qa_presentation.reject_history_edit();
REVOKE ALL ON ALL TABLES IN SCHEMA qa_presentation FROM PUBLIC;
COMMIT;
