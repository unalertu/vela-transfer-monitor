"""Fit from PostgreSQL. A larger anomaly score means a less typical transfer."""
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import confusion_matrix, precision_score, recall_score, f1_score

VERSION = 'IF-2'
FEATURES = ['log_amount', 'relative_amount', 'balance_share',
            'hour_of_day', 'recent_count', 'new_recipient']


def input_matrix(db, split):
    rows = db.execute(
        f"SELECT {', '.join(FEATURES)} FROM model_inputs WHERE split = %s ORDER BY id",
        (split,)
    ).fetchall()
    return np.array([list(row.values()) for row in rows], dtype=float)


def train_and_test(db):
    train = input_matrix(db, 'train')
    test = input_matrix(db, 'test')
    # Same rows and settings. The baseline sees only the first three columns.
    _, baseline = evaluate(db, train[:, :3], test[:, :3], 'IF-1')
    detector, metrics = evaluate(db, train, test, VERSION)
    metrics['baseline'] = baseline
    return detector, metrics


def evaluate(db, train, test, version):
    detector = IsolationForest(n_estimators=100, contamination=0.03, random_state=307)
    detector.fit(train)
    predicted = detector.predict(test) == -1

    # Labels are only used after the model has made its decisions.
    labels = db.execute(
        "SELECT actual_anomaly FROM samples WHERE split='test' ORDER BY id"
    ).fetchall()
    actual = [row['actual_anomaly'] for row in labels]
    tn, fp, fn, tp = confusion_matrix(actual, predicted, labels=[False, True]).ravel()
    metrics = {
        'version': version, 'train': len(train), 'test': len(test),
        'threshold': float(-detector.offset_),
        'precision': float(precision_score(actual, predicted, zero_division=0)),
        'recall': float(recall_score(actual, predicted, zero_division=0)),
        'f1': float(f1_score(actual, predicted, zero_division=0)),
        'tp': int(tp), 'fp': int(fp), 'tn': int(tn), 'fn': int(fn)
    }
    return detector, metrics


def score_transfer(db, detector, transfer_id):
    row = db.execute(
        "SELECT * FROM live_inputs WHERE id=%s",
        (transfer_id,)
    ).fetchone()
    features = np.array([[row[key] for key in FEATURES]], dtype=float)
    score = float(-detector.score_samples(features)[0])
    # PostgreSQL compares the two numbers and opens an alert if needed.
    db.execute("""
        INSERT INTO predictions(transfer_id, model_version, anomaly_score, threshold,
                                typical_amount, recent_count, new_recipient)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """, (transfer_id, VERSION, score, float(-detector.offset_),
          row['typical_amount'], row['recent_count'], row['new_recipient']))
