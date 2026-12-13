CREATE TABLE customers (
    id integer PRIMARY KEY,
    full_name text NOT NULL
);

CREATE TABLE accounts (
    id integer PRIMARY KEY,
    customer_id integer NOT NULL REFERENCES customers(id),
    account_no text NOT NULL UNIQUE,
    balance numeric(14,2) NOT NULL CHECK (balance >= 0)
);

-- Independent observations for the experiment. They do not move demo funds.
CREATE TABLE samples (
    id integer PRIMARY KEY,
    sender_id integer NOT NULL REFERENCES accounts(id),
    amount numeric(14,2) NOT NULL CHECK (amount > 0),
    balance_before numeric(14,2) NOT NULL CHECK (balance_before >= amount),
    split text NOT NULL CHECK (split IN ('train','test')),
    actual_anomaly boolean NOT NULL
);

CREATE TABLE transfers (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sender_id integer NOT NULL REFERENCES accounts(id),
    recipient_id integer NOT NULL REFERENCES accounts(id),
    amount numeric(14,2) NOT NULL CHECK (amount > 0),
    balance_before numeric(14,2) NOT NULL CHECK (balance_before >= amount),
    note varchar(80) NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (sender_id <> recipient_id)
);

CREATE INDEX sent_history ON transfers(sender_id, created_at DESC);
CREATE INDEX received_history ON transfers(recipient_id, created_at DESC);
CREATE INDEX training_senders ON samples(sender_id) WHERE split = 'train';

-- Only the training split defines normal behaviour, even when testing.
CREATE VIEW sender_profile AS
SELECT sender_id, avg(amount) AS typical_amount
FROM samples WHERE split = 'train' GROUP BY sender_id;

CREATE TABLE predictions (
    transfer_id integer PRIMARY KEY REFERENCES transfers(id),
    model_version text NOT NULL,
    anomaly_score double precision NOT NULL,
    threshold double precision NOT NULL,
    flagged boolean GENERATED ALWAYS AS (anomaly_score > threshold) STORED
);

CREATE TABLE alerts (
    transfer_id integer PRIMARY KEY REFERENCES predictions(transfer_id),
    status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Cleared','Escalated')),
    reviewed_at timestamptz,
    CHECK ((status = 'Open') = (reviewed_at IS NULL))
);

-- The caller starts a transaction. A failure also rolls back the balances.
CREATE PROCEDURE make_transfer(
    IN sender integer, IN recipient integer, IN value numeric, IN memo text,
    OUT new_id integer
)
LANGUAGE plpgsql AS $$
DECLARE
    old_balance numeric;
BEGIN
    IF sender = recipient OR value <= 0 OR value <> round(value, 2) THEN
        RAISE EXCEPTION 'Invalid transfer' USING ERRCODE = '22023';
    END IF;

    -- Both accounts are locked in the same order for concurrent transfers.
    PERFORM id FROM accounts WHERE id IN (sender, recipient) ORDER BY id FOR UPDATE;
    SELECT balance INTO old_balance FROM accounts WHERE id = sender;
    IF old_balance IS NULL OR NOT EXISTS (SELECT 1 FROM accounts WHERE id = recipient) THEN
        RAISE EXCEPTION 'Unknown account' USING ERRCODE = '22023';
    END IF;
    IF old_balance < value THEN
        RAISE EXCEPTION 'Insufficient balance' USING ERRCODE = '22023';
    END IF;

    UPDATE accounts SET balance = balance - value WHERE id = sender;
    UPDATE accounts SET balance = balance + value WHERE id = recipient;
    INSERT INTO transfers(sender_id, recipient_id, amount, balance_before, note)
    VALUES (sender, recipient, value, old_balance, memo)
    RETURNING id INTO new_id;
END;
$$;

-- The trigger only creates the review item. The model supplies the score.
CREATE FUNCTION open_alert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO alerts(transfer_id) VALUES (NEW.transfer_id);
    RETURN NEW;
END;
$$;

CREATE TRIGGER after_flagged_prediction
AFTER INSERT ON predictions
FOR EACH ROW WHEN (NEW.flagged)
EXECUTE FUNCTION open_alert();
