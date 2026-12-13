INSERT INTO customers (id, full_name) VALUES
(1,'Deniz Kaya'), (2,'Ece Yılmaz'), (3,'Mert Demir'), (4,'Selin Aras'),
(5,'Can Koç'), (6,'İpek Aydın'), (7,'Bora Aksoy'), (8,'Ada Şahin'),
(9,'Ozan Yıldız'), (10,'Lara Aslan'), (11,'Emir Kurt'), (12,'Nil Eren');

INSERT INTO accounts (id, customer_id, account_no, balance)
SELECT id, id, 'VL 0042 9110 ' || (4815 + id * 13), 90000.00 FROM customers;

-- Reproducible simulation. Each sender has a different spending scale.
-- The two distributions overlap so the labels are not a simple cutoff.
SELECT setseed(0.307);
WITH draws AS MATERIALIZED (
    SELECT n, 1 + (n-1) % 12 AS sender,
           (n > 3600 AND random() < 0.08) AS unusual,
           random() AS size_draw, random() AS balance_draw
    FROM generate_series(1,4800) AS n
), scenarios AS (
    SELECT *, (280 + sender * 95) *
      CASE WHEN unusual THEN 1.8 + size_draw * 23
           ELSE 0.12 + 4 * power(size_draw, 3) END AS value
    FROM draws
)
INSERT INTO samples(id, sender_id, amount, balance_before, split, actual_anomaly)
SELECT n, sender, round(value::numeric,2),
       round((value + 5000 + 115000 * balance_draw)::numeric,2),
       CASE WHEN n <= 3600 THEN 'train' ELSE 'test' END, unusual
FROM scenarios ORDER BY n;

-- Opening activity goes through the same procedure as customer transfers.
DO $$
DECLARE
    item record;
    chosen_id integer;
BEGIN
    FOR item IN SELECT * FROM (VALUES
      (1, 5, 350.00, 'Lunch', 186),
      (2, 1, 800.00, 'Tickets', 167),
      (1, 4, 16000.00, 'Studio deposit', 151),
      (1, 6, 625.00, 'Books', 128),
      (8, 1, 2900.00, 'Project share', 100),
      (1, 9, 200.00, 'Coffee', 79),
      (3, 1, 12000.00, 'Travel refund', 54),
      (1, 5, 475.00, 'Groceries', 40),
      (1, 4, 980.00, 'Concert tickets', 28),
      (3, 1, 2500.00, 'Weekend trip', 19),
      (1, 2, 450.00, 'Dinner', 2)
    ) AS examples(s,r,v,m,h)
    LOOP
        CALL make_transfer(item.s, item.r, item.v, item.m, chosen_id);
        UPDATE transfers SET created_at = now() - item.h * interval '1 hour'
        WHERE id = chosen_id;
    END LOOP;
END;
$$;
