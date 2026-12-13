"""Vela is a local simulation. Both demo views use fictional data."""
import os
import re
from decimal import Decimal

import psycopg
from psycopg.rows import dict_row
from flask import Flask, jsonify, request
from model import train_and_test, score_transfer

app = Flask(__name__, static_url_path='')
app.config['MAX_CONTENT_LENGTH'] = 16384
DEMO_ACCOUNT = 1


def connect(snapshot=False):
    db = psycopg.connect(os.environ['DATABASE_URL'], row_factory=dict_row)
    if snapshot:
        db.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
        db.read_only = True
    return db


def startup():
    with connect() as db:
        detector, results = train_and_test(db)
        missing = db.execute("""
            SELECT id FROM transfers t LEFT JOIN predictions p ON t.id = p.transfer_id
            WHERE p.transfer_id IS NULL ORDER BY id
        """).fetchall()
        for row in missing:
            score_transfer(db, detector, row['id'])
    return detector, results


model, metrics = startup()


@app.get('/')
def index():
    return app.send_static_file('index.html')


@app.get('/docs')
def docs():
    return app.send_static_file('docs.html')


@app.get('/api/health')
def health():
    with connect() as db:
        db.execute('SELECT 1')
    return {'status': 'ok'}


@app.get('/api/metrics')
def evaluation():
    return metrics


@app.get('/api/dashboard')
def dashboard():
    with connect(snapshot=True) as db:
        accounts = db.execute("""
            SELECT a.id, a.account_no, c.full_name, round(p.typical_amount,2) AS typical,
                   p.history_size, p.favorite_id, p.usual_hour, p.today_count,
                   CASE WHEN a.id=%s THEN a.balance END AS balance
            FROM accounts a JOIN customers c ON a.customer_id=c.id
            JOIN live_profile p ON a.id=p.sender_id ORDER BY a.id
        """, (DEMO_ACCOUNT,)).fetchall()
        rows = db.execute('SELECT * FROM transfer_history ORDER BY id DESC').fetchall()
        days = db.execute("""
            CALL daily_report((now() AT TIME ZONE 'Europe/Istanbul')::date, NULL)
        """).fetchone()['days']
        top = db.execute("""
            SELECT sender_id, sender, count(*) AS total FROM transfer_history
            WHERE flagged GROUP BY sender_id, sender ORDER BY total DESC, sender_id LIMIT 3
        """).fetchall()
    return jsonify(account_id=DEMO_ACCOUNT, accounts=accounts, transfers=rows,
                   metrics=metrics, days=days, top=top)


def body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


@app.post('/api/transfers')
def transfer():
    data = body()
    recipient = data.get('recipient_id')
    amount = str(data.get('amount', ''))
    note = data.get('note', '')
    if type(recipient) is not int or not 1 <= recipient <= 2147483647 or recipient == DEMO_ACCOUNT:
        return {'error': 'Select a different recipient.'}, 400
    if not re.fullmatch(r'[0-9]{1,10}(\.[0-9]{1,2})?', amount) or Decimal(amount) <= 0:
        return {'error': 'Enter a positive amount with up to two decimal places.'}, 400
    if not isinstance(note, str) or len(note) > 80 or '\x00' in note:
        return {'error': 'Use a valid note of up to 80 characters.'}, 400

    try:
        # Exiting this block commits everything together or rolls it all back.
        with connect() as db:
            result = db.execute('CALL make_transfer(%s,%s,%s,%s,NULL)',
                                (DEMO_ACCOUNT, recipient, Decimal(amount), note.strip()))
            transfer_id = result.fetchone()['new_id']
            score_transfer(db, model, transfer_id)
            receipt = db.execute('SELECT * FROM transfer_history WHERE id=%s',
                                 (transfer_id,)).fetchone()
        return jsonify(receipt), 201
    except psycopg.errors.InvalidParameterValue as error:
        return {'error': error.diag.message_primary}, 400


@app.patch('/api/alerts/<int:transfer_id>')
def review(transfer_id):
    data = body()
    status = data.get('status')
    note = data.get('note', '')
    if not isinstance(note, str) or len(note) > 160 or '\x00' in note:
        return {'error': 'Use a valid review note of up to 160 characters.'}, 400
    if status not in ('Cleared', 'Escalated'):
        return {'error': 'Choose Cleared or Escalated.'}, 400
    with connect() as db:
        result = db.execute("""
            UPDATE alerts SET status=%s, review_note=%s, reviewed_at=now()
            WHERE transfer_id=%s AND status='Open' RETURNING *
        """, (status, note.strip(), transfer_id)).fetchone()
    if not result:
        return {'error': 'This alert is unavailable or already reviewed.'}, 409
    return result
