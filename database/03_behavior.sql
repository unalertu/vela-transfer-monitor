-- IF-2: add a clock and payees to the same 4,800 synthetic observations.
-- Each sender has 60 training days followed by 20 test days, five sends per day.
ALTER TABLE samples ADD COLUMN occurred_at timestamp;
ALTER TABLE samples ADD COLUMN recipient_id integer REFERENCES accounts(id);
SELECT setseed(0.42);
WITH events AS MATERIALIZED (
    SELECT id, (id-1)/12 AS n, random() AS hour_draw, random() AS payee_draw,
           random() AS minute_draw
    FROM generate_series(1,4800) AS id
)
UPDATE samples s SET
    occurred_at = timestamp '2026-01-01' + (n/5) * interval '1 day'
        + (CASE WHEN s.actual_anomaly AND hour_draw < 0.5 THEN 2
                WHEN hour_draw < 0.08 THEN floor(24*hour_draw/0.08)::int
                ELSE 8 + floor(14*hour_draw)::int END) * interval '1 hour'
        + floor(3600*minute_draw) * interval '1 second',
    recipient_id = 1 + (sender_id + CASE
        WHEN s.actual_anomaly AND payee_draw < 0.5 THEN 6 + floor(10*payee_draw)::int
        ELSE floor(5*payee_draw)::int END) % 12
FROM events WHERE s.id = events.id;
ALTER TABLE samples ALTER COLUMN occurred_at SET NOT NULL;
ALTER TABLE samples ALTER COLUMN recipient_id SET NOT NULL;
ALTER TABLE samples ADD CHECK (sender_id <> recipient_id);

-- Test labels stay out of the features. Only past events count.
DROP VIEW IF EXISTS model_inputs;  -- remove the older IF-1 view during upgrades
CREATE VIEW model_inputs AS
SELECT s.id, s.split, ln(1+s.amount) AS log_amount,
       s.amount/p.typical_amount AS relative_amount, s.amount/s.balance_before AS balance_share,
       extract(hour FROM s.occurred_at)::int AS hour_of_day,
       count(*) OVER (PARTITION BY s.sender_id ORDER BY s.occurred_at
           RANGE BETWEEN interval '1 hour' PRECEDING AND interval '1 microsecond' PRECEDING) AS recent_count,
       row_number() OVER (PARTITION BY s.sender_id, s.recipient_id ORDER BY s.occurred_at, s.id) = 1
           AS new_recipient
FROM samples s JOIN sender_profile p ON p.sender_id = s.sender_id;

-- One final decision per alert. Keep the review trail for the presentation.
ALTER TABLE alerts ADD COLUMN review_note varchar(160) NOT NULL DEFAULT '';
CREATE TABLE review_history (
    transfer_id integer PRIMARY KEY REFERENCES alerts(transfer_id),
    decision text NOT NULL CHECK (decision IN ('Cleared','Escalated')),
    decided_at timestamptz NOT NULL,
    note varchar(160) NOT NULL
);
INSERT INTO review_history
SELECT transfer_id, status, reviewed_at, review_note FROM alerts WHERE status <> 'Open';

CREATE FUNCTION log_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO review_history VALUES (NEW.transfer_id, NEW.status, NEW.reviewed_at, NEW.review_note);
    RETURN NEW;
END;
$$;
CREATE TRIGGER after_review AFTER UPDATE OF status ON alerts
FOR EACH ROW WHEN (OLD.status = 'Open' AND NEW.status <> 'Open')
EXECUTE FUNCTION log_review();

-- Only accepted transfers contribute to a live profile.
CREATE VIEW trusted_transfers AS
SELECT t.*, extract(hour FROM t.created_at AT TIME ZONE 'Europe/Istanbul')::int AS local_hour
FROM transfers t JOIN predictions p ON p.transfer_id=t.id
LEFT JOIN alerts a ON a.transfer_id=t.id
WHERE NOT p.flagged OR a.status='Cleared';

CREATE VIEW live_profile AS
WITH ranked AS (
    SELECT *, row_number() OVER (PARTITION BY sender_id ORDER BY id DESC) AS position
    FROM trusted_transfers
)
SELECT p.sender_id, coalesce(avg(t.amount), p.typical_amount) AS typical_amount,
       count(t.id) AS history_size,
       mode() WITHIN GROUP (ORDER BY t.recipient_id) AS favorite_id,
       mode() WITHIN GROUP (ORDER BY t.local_hour) AS usual_hour,
       (SELECT count(*) FROM trusted_transfers d WHERE d.sender_id=p.sender_id
         AND (d.created_at AT TIME ZONE 'Europe/Istanbul')::date =
             (now() AT TIME ZONE 'Europe/Istanbul')::date) AS today_count
FROM sender_profile p LEFT JOIN ranked t ON t.sender_id=p.sender_id AND t.position<=20
GROUP BY p.sender_id, p.typical_amount;

-- Freeze the profile used at scoring time. IF-1 used only the training mean.
ALTER TABLE predictions ADD COLUMN typical_amount numeric CHECK (typical_amount > 0);
ALTER TABLE predictions ADD COLUMN recent_count integer CHECK (recent_count >= 0);
ALTER TABLE predictions ADD COLUMN new_recipient boolean;
UPDATE predictions p SET typical_amount=s.typical_amount
FROM transfers t JOIN sender_profile s ON s.sender_id=t.sender_id WHERE t.id=p.transfer_id;
ALTER TABLE predictions ALTER COLUMN typical_amount SET NOT NULL;

-- Called for a newly inserted transfer, before it has a prediction.
CREATE VIEW live_inputs AS
SELECT t.id, p.typical_amount, ln(1+t.amount) AS log_amount,
       t.amount/p.typical_amount AS relative_amount, t.amount/t.balance_before AS balance_share,
       extract(hour FROM t.created_at AT TIME ZONE 'Europe/Istanbul')::int AS hour_of_day,
       (SELECT count(*) FROM transfers prev WHERE prev.sender_id=t.sender_id AND prev.id<t.id
           AND prev.created_at BETWEEN t.created_at - interval '1 hour' AND t.created_at) AS recent_count,
       NOT EXISTS (SELECT 1 FROM samples s WHERE s.split='train'
           AND s.sender_id=t.sender_id AND s.recipient_id=t.recipient_id)
       AND NOT EXISTS (SELECT 1 FROM trusted_transfers prev WHERE prev.sender_id=t.sender_id
           AND prev.recipient_id=t.recipient_id AND prev.id<t.id) AS new_recipient
FROM transfers t JOIN live_profile p ON p.sender_id=t.sender_id
WHERE NOT EXISTS (SELECT 1 FROM predictions saved WHERE saved.transfer_id=t.id);

-- The receipt reads saved inputs, never the sender's current profile.
CREATE OR REPLACE VIEW transfer_history AS
SELECT t.*, s.full_name AS sender, r.full_name AS recipient,
       p.anomaly_score, p.threshold, p.flagged, p.model_version, a.status, a.reviewed_at,
       p.typical_amount, p.recent_count, p.new_recipient,
       extract(hour FROM t.created_at AT TIME ZONE 'Europe/Istanbul')::int AS hour_of_day,
       h.note AS review_note
FROM transfers t
JOIN accounts sa ON sa.id=t.sender_id
JOIN customers s ON s.id=sa.customer_id
JOIN accounts ra ON ra.id=t.recipient_id
JOIN customers r ON r.id=ra.customer_id
JOIN predictions p ON p.transfer_id=t.id
LEFT JOIN alerts a ON a.transfer_id=t.id
LEFT JOIN review_history h ON h.transfer_id=t.id;

-- Include days with zero activity so the seven bars are comparable.
CREATE PROCEDURE daily_report(IN last_day date, OUT days jsonb)
LANGUAGE plpgsql AS $$
BEGIN
    SELECT jsonb_agg(summary ORDER BY day) INTO days FROM (
        SELECT last_day-n AS day, count(t.id) AS total, coalesce(sum(t.amount),0) AS volume,
               count(*) FILTER (WHERE t.flagged) AS flagged
        FROM generate_series(0,6) AS n
        LEFT JOIN transfer_history t ON (t.created_at AT TIME ZONE 'Europe/Istanbul')::date=last_day-n
        GROUP BY last_day-n
    ) summary;
END;
$$;
