-- Optional, manual installation on verified QA only. No legacy values are rewritten.
BEGIN;
SET LOCAL lock_timeout = '2s';
CREATE SCHEMA qa_vocabulary;
REVOKE ALL ON SCHEMA qa_vocabulary FROM PUBLIC;
CREATE TABLE qa_vocabulary.preferences (
  scope text NOT NULL CHECK (scope='qa'),
  feature text NOT NULL CHECK (feature='vocabulary-publishing'),
  state text NOT NULL CHECK (state IN ('inherit','pause')),
  revision integer NOT NULL CHECK (revision>=0),
  actor text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('initial','catalog-review','review-complete')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,feature)
);
INSERT INTO qa_vocabulary.preferences(scope,feature,state,revision,actor,reason)
VALUES ('qa','vocabulary-publishing','inherit',0,'installation','initial');
CREATE TABLE qa_vocabulary.history (
  scope text NOT NULL, feature text NOT NULL, revision integer NOT NULL CHECK (revision>0),
  request_id uuid NOT NULL UNIQUE,
  old_state text NOT NULL CHECK (old_state IN ('inherit','pause')),
  new_state text NOT NULL CHECK (new_state IN ('inherit','pause')),
  actor text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('catalog-review','review-complete')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,feature,revision),
  FOREIGN KEY(scope,feature) REFERENCES qa_vocabulary.preferences(scope,feature)
);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE OR TRUNCATE ON qa_vocabulary.history
FOR EACH STATEMENT EXECUTE FUNCTION qa_presentation.reject_history_edit();
REVOKE ALL ON ALL TABLES IN SCHEMA qa_vocabulary FROM PUBLIC;

-- Only the reviewed vocabulary upsert participates. Shared locks last through publication audit.
CREATE FUNCTION qa_vocabulary.guard_publish() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE decision text;
BEGIN
  SELECT state INTO decision FROM qa_vocabulary.preferences
    WHERE scope='qa' AND feature='vocabulary-publishing' FOR SHARE;
  IF decision='pause' THEN
    RAISE EXCEPTION 'Vocabulary publication paused' USING ERRCODE='QV001';
  ELSIF decision IS DISTINCT FROM 'inherit' THEN
    RAISE EXCEPTION 'Vocabulary state unavailable' USING ERRCODE='QV002';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER qa_vocabulary_publish BEFORE INSERT OR UPDATE ON public.admin_settings
FOR EACH ROW WHEN (NEW.key='cravingBuddyVocabularyV1')
EXECUTE FUNCTION qa_vocabulary.guard_publish();
COMMIT;
