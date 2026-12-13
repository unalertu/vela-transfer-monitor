# Vela · Detecting unusual bank transfers

Vela is a local classroom simulation for CMP307 Database Management Systems. It connects a React interface, Flask, PostgreSQL and an Isolation Forest. The customer sends fictional funds. The admin reviews flagged transfers. Both views use the same database and intentionally share one local session.

**Scope** — Use fictional data only. The role switch is for a class demonstration. There is no sign-in, external payment service or real bank connection. The fixed local database password is for this isolated example. Keep the service on localhost.

![Application architecture](docs/diagrams/architecture.png)

## Run with Docker

Start Docker Desktop with Linux containers. Open a terminal in this folder. The first build downloads dependencies. You do not need a separate local installation of Node, Python or PostgreSQL.

```sh
docker compose up -d --build --wait
docker compose ps
```

Open [Vela](http://127.0.0.1:5080) and [Swagger UI](http://127.0.0.1:5080/docs). The database is reachable only through the Compose network. The web service binds to local port 5080. If the build fails, check `docker compose logs web db`. Ensure the database folder is accessible to Docker Desktop.

## Demonstrate the two views

1. In **Customer**, select Ece Yılmaz, choose ₺500, review and confirm. Note the receipt ID.
2. Send ₺18,000 and choose **View in admin**. Compare the anomaly score and threshold. A flagged transfer is sent and then reviewed.
3. In **Admin → Transfers**, search for either ID. Add a review note and use **Escalate** or **Clear alert** once. Escalation excludes the payment from the profile. Clearing it accepts it into the history. Both preserve the balances and score. Open **Overview → Decision history** to see the note.
4. In **Admin → Model**, check the evaluation table. These counts refer to the fixed test set. Live transfers do not change them.

On a new database the starting customer balance after 11 sample transfers is ₺89,120. Each confirmed transfer changes the balance. To rehearse without spending more, inspect the existing ₺450 and ₺16,000 records. Their IDs are TR-00011 and TR-00003.

## Inspect the database

```sh
docker compose exec db psql -U vela -d vela
```

In psql, run the queries in [demo_query.txt](database/demo_query.txt). Use `\q` to exit. The transfer ID in PostgreSQL is the numeric part of the receipt ID.

- [Tables, views, procedure and trigger](database/01_schema.sql)
- [Reproducible synthetic records and example transfers](database/02_data.sql)
- [IF-2 features, live profiles, review history and daily report](database/03_behavior.sql)
- [Model training, testing and scoring](backend/model.py)
- [Flask API and transaction boundary](backend/app.py)
- [Data model](docs/diagrams/data-model.svg) and [workflow](docs/diagrams/workflow.svg)
- [Postman collection](docs/Vela.postman_collection.json) — import and run requests in order. The large transfer sets the collection's transferId for the review request. POST and PATCH modify demo records.
- [OpenAPI definition](frontend/public/openapi.json)

## Evaluation

Both models read the same 3,600 training rows and 1,200 test rows from PostgreSQL. The SQL generator creates overlapping amounts, times and recipient patterns for 12 fictional senders. It simulates 92 anomalies, some with night-time activity or unfamiliar payees. Dates are synthetic. After generation the labels are excluded from both feature sets. Both experiments use training means, 100 trees, seed 307 and a 3% training cutoff.

| Version | Inputs | Precision | Recall | F1 | False alerts | Missed |
|---|---|---:|---:|---:|---:|---:|
| IF-1 | Log amount, amount / mean, balance share | 65.0% | 87.0% | 74.4% | 43 | 12 |
| IF-2 | Previous three plus local hour, prior sends in one hour, new recipient | 69.4% | 83.7% | 75.9% | 34 | 15 |

IF-2 detected 77 of 92 anomalies and correctly accepted 1,074 ordinary test cases. Its score threshold is about 0.5872. Higher scores trigger review. The scores do not measure the probability of fraud. These numbers describe the fixed experiment only.

## Live history

The active model is IF-2. A separate SQL view calculates a rolling mean over up to 20 normal or cleared sends. It falls back to the training mean when no accepted history exists. Recipient familiarity uses training and accepted live history. The hourly count includes every earlier send in the last hour. The frequent recipient and hour are descriptive statistics. Receipts read saved values. Old IF-1 scores remain unchanged after an upgrade. On a fresh install the 11 example transfers are scored by IF-2.

The second trigger records one final decision per alert. The daily_report procedure returns seven Istanbul calendar days including empty ones. Use the date, minimum and maximum fields in Transfers to narrow the history.

## Tests and measurement

```sh
docker compose exec -T web python -m unittest -v
docker compose exec -T web python benchmark.py
```

The tests use a temporary schema and roll it back. They include a deliberate scoring failure to check both balances. The benchmark compares a normal query plan with a sequential scan for the same sender average. Timings depend on the host and cache.

## Stop or reopen

```sh
docker compose stop
docker compose start
```

Compose keeps records in its named volume. The initialization scripts run only on an empty volume.

## Independent rehearsal

Start a second copy on [port 5082](http://127.0.0.1:5082) with a different Compose project name and volume. The override uses a current Docker Compose with support for the !override tag.

```sh
docker compose -p vela-rehearsal -f compose.yaml -f compose.rehearsal.yaml up -d --build --wait
```

To reset only the practice copy, run the following command and then start the practice copy again. It removes the practice volume and its demo history.

```sh
docker compose -p vela-rehearsal -f compose.yaml -f compose.rehearsal.yaml down -v
```

## Upgrading an existing IF-1 database

Skip this section on fresh installations and on databases that already have review_history. For an old IF-1 volume, back it up, pause transfers, and run this migration once with the database service running.

```sh
docker compose exec -T db psql -U vela -d vela --single-transaction -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/03_behavior.sql
docker compose up -d --build --wait
```

## References

- [PostgreSQL transactions](https://www.postgresql.org/docs/17/tutorial-transactions.html) and [trigger behavior](https://www.postgresql.org/docs/17/trigger-definition.html)
- [PostgreSQL execution plans](https://www.postgresql.org/docs/17/using-explain.html)
- [Scikit-learn Isolation Forest](https://scikit-learn.org/1.7/modules/generated/sklearn.ensemble.IsolationForest.html)
