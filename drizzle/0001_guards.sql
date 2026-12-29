-- The monthly state machine, enforced a second time beneath the application.
-- Keep in step with src/modules/challenge/machine.ts; tests/db/challenge.test.ts compares the two.
CREATE FUNCTION challenge_transition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.ended_at IS NOT NULL AND (NEW.state IS DISTINCT FROM OLD.state OR NEW.month IS DISTINCT FROM OLD.month OR NEW.ended_at IS DISTINCT FROM OLD.ended_at) THEN
    RAISE EXCEPTION 'monthly challenge % has ended and cannot change', OLD.month USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.reroll_used_at IS NOT NULL AND NEW.reroll_used_at IS DISTINCT FROM OLD.reroll_used_at THEN
    RAISE EXCEPTION 'the free reroll for % has already been used', OLD.month USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state <> OLD.state AND (OLD.state, NEW.state) NOT IN (
    ('AVAILABLE','SHORTLIST_GENERATED'), ('AVAILABLE','CLOSED'), ('AVAILABLE','ARCHIVED'),
    ('SHORTLIST_GENERATED','ACTIVE'), ('SHORTLIST_GENERATED','CLOSED'), ('SHORTLIST_GENERATED','ARCHIVED'),
    ('ACTIVE','SHORTLIST_GENERATED'), ('ACTIVE','COMPLETED'), ('ACTIVE','REPLACEMENT_AVAILABLE'), ('ACTIVE','CLOSED'), ('ACTIVE','UNFINISHED'),
    ('REPLACEMENT_AVAILABLE','SHORTLIST_GENERATED'), ('REPLACEMENT_AVAILABLE','CLOSED'), ('REPLACEMENT_AVAILABLE','ARCHIVED')
  ) THEN
    RAISE EXCEPTION 'invalid challenge transition % -> %', OLD.state, NEW.state USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER challenge_transition_guard BEFORE UPDATE ON monthly_challenges FOR EACH ROW EXECUTE FUNCTION challenge_transition_guard();
--> statement-breakpoint
-- The coin ledger is append-only. Only game_id may change, so that merging duplicate games keeps the link.
CREATE FUNCTION coin_ledger_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN
      RAISE EXCEPTION 'coin transactions cannot be deleted' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'game_id') IS DISTINCT FROM (to_jsonb(OLD) - 'game_id') THEN
    RAISE EXCEPTION 'coin transactions cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER coin_ledger_guard BEFORE UPDATE OR DELETE ON coin_transactions FOR EACH ROW EXECUTE FUNCTION coin_ledger_guard();
