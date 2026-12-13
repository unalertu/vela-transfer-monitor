"""Integration tests against a temporary PostgreSQL schema in one rollback."""
from contextlib import contextmanager
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from decimal import Decimal
import uuid

import app
from model import train_and_test


class Demo(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = app.connect()
        cls.addClassCleanup(cls.db.close)   # close without commit => roll back
        name = 'test_' + uuid.uuid4().hex
        cls.db.execute('CREATE SCHEMA ' + name)
        cls.db.execute('SET LOCAL search_path TO ' + name)
        for script in sorted(Path('/app/database').glob('*.sql')):
            cls.db.execute(script.read_text())
        assert cls.db.execute('SELECT count(*) AS n FROM transfers').fetchone()['n'] == 11

        @contextmanager
        def connection(snapshot=False):
            with cls.db.transaction():
                yield cls.db

        connection_patch = patch('app.connect', connection)
        connection_patch.start()
        cls.addClassCleanup(connection_patch.stop)
        app.startup()
        cls.client = app.app.test_client()

    def setUp(self):
        transaction = self.db.transaction(force_rollback=True)
        self.enterContext(transaction)

    def balances(self):
        return [x['balance'] for x in self.db.execute('SELECT balance FROM accounts ORDER BY id')]

    def send(self, amount, recipient=2):
        return self.client.post('/api/transfers', json={
            'recipient_id': recipient, 'amount': amount, 'note': 'Class demo'
        })

    def test_balances_and_readback(self):
        before = self.balances()
        result = self.send('500.11')
        self.assertEqual(result.status_code, 201)
        self.assertFalse(result.json['flagged'])
        after = self.balances()
        self.assertEqual(before[0] - after[0], Decimal('500.11'))
        self.assertEqual(after[1] - before[1], Decimal('500.11'))
        self.assertEqual(sum(before), sum(after))
        dashboard = self.client.get('/api/dashboard').json
        self.assertEqual(result.json, dashboard['transfers'][0])
        self.assertIsNone(result.json['status'])

    def test_alert_and_review(self):
        row = self.send('18000').json
        self.assertTrue(row['flagged'])
        self.assertEqual(row['status'], 'Open')
        url = '/api/alerts/' + str(row['id'])
        self.assertEqual(self.client.patch(url, json={'status':'Other'}).status_code, 400)
        result = self.client.patch(url, json={'status':'Escalated'})
        self.assertEqual(result.json['status'], 'Escalated')
        self.assertTrue(result.json['reviewed_at'])
        self.assertEqual(self.client.patch(url, json={'status':'Cleared'}).status_code, 409)

    def profile(self):
        person = self.client.get('/api/dashboard').json['accounts'][0]
        # A flagged payment still moves money. Only the spending profile stays unchanged.
        return {key: person[key] for key in ('typical','today_count','favorite_id','usual_hour','history_size')}

    def test_review_and_frozen_profile(self):
        before = self.profile()
        row = self.send('18000', 12).json
        self.assertTrue(row['new_recipient'])
        self.assertEqual(row['model_version'], 'IF-2')
        self.assertEqual(self.profile(), before)
        url = '/api/alerts/' + str(row['id'])
        self.assertEqual(self.client.patch(url, json={'status':'Cleared', 'note':'x'*161}).status_code, 400)
        self.assertEqual(self.client.patch(url, json={'status':'Cleared', 'note':'Verified'}).status_code, 200)
        self.assertNotEqual(self.profile()['typical'], before['typical'])
        self.assertEqual(self.profile()['today_count'], before['today_count'] + 1)
        receipt = self.client.get('/api/dashboard').json['transfers'][0]
        for key in ['typical_amount', 'anomaly_score', 'threshold', 'recent_count', 'new_recipient']:
            self.assertEqual(receipt[key], row[key])
        self.assertEqual(receipt['review_note'], 'Verified')
        self.assertFalse(self.send('60', 12).json['new_recipient'])

    def test_escalation_and_hourly_activity(self):
        before = self.profile()
        row = self.send('18000', 12).json
        url = '/api/alerts/' + str(row['id'])
        self.client.patch(url, json={'status':'Escalated', 'note':'Check sender'})
        self.assertEqual(self.profile(), before)
        follow = self.send('450', 12).json
        self.assertTrue(follow['new_recipient'])
        self.assertEqual(follow['recent_count'], row['recent_count'] + 1)
        self.assertEqual(self.db.execute('SELECT count(*) AS n FROM review_history').fetchone()['n'], 1)

    def test_weekly_report(self):
        self.send('18000')
        data = self.client.get('/api/dashboard').json
        self.assertEqual(len(data['days']), 7)
        today = data['days'][-1]
        self.assertGreaterEqual(today['volume'], 18000)
        self.assertGreaterEqual(today['flagged'], 1)
        self.assertEqual(sum(x['total'] for x in data['days']), self.db.execute(
            "SELECT count(*) AS n FROM transfers WHERE created_at::date >= current_date-6"
        ).fetchone()['n'])
        self.assertTrue(data['top'])

    def test_matching_cohorts(self):
        for result in [app.metrics, app.metrics['baseline']]:
            self.assertEqual(result['test'], 1200)
            self.assertEqual(result['train'], 3600)
            self.assertEqual(result['tp'] + result['fn'], 92)
        self.assertEqual(app.metrics['baseline']['version'], 'IF-1')
        self.assertLess(self.db.execute(
            "SELECT max(occurred_at) AS t FROM samples WHERE split='train'"
        ).fetchone()['t'], self.db.execute(
            "SELECT min(occurred_at) AS t FROM samples WHERE split='test'"
        ).fetchone()['t'])

    def test_bad_inputs(self):
        before = self.balances()
        for amount in ['900000', '-40', '1.234', 'NaN', '0', '1e4', None]:
            self.assertEqual(self.send(amount).status_code, 400)
        for person in [1, 99, '2', False]:
            self.assertEqual(self.send('50', person).status_code, 400)
        self.assertEqual(before, self.balances())

    def test_model_failure_undoes_transfer(self):
        before = self.balances()
        with patch('app.score_transfer', side_effect=RuntimeError('demo interruption')):
            with patch.dict(app.app.config, TESTING=True):
                with self.assertRaises(RuntimeError):
                    self.send('500')
        self.assertEqual(before, self.balances())
        self.assertEqual(len(self.client.get('/api/dashboard').json['transfers']), 11)

    def test_labels_do_not_change_the_model(self):
        model, metrics = train_and_test(self.db)
        self.assertEqual(metrics, app.metrics)
        self.assertEqual(sum(metrics[key] for key in ['tp','tn','fp','fn']), 1200)
        self.db.execute("UPDATE samples SET actual_anomaly=NOT actual_anomaly WHERE split='test'")
        other, changed = train_and_test(self.db)
        self.assertEqual(model.offset_, other.offset_)
        self.assertEqual(metrics['tp'], changed['fp'])

    def test_ui_and_documentation(self):
        for path in ['/', '/docs', '/openapi.json', '/swagger/swagger-ui-bundle.js', '/api/health', '/api/metrics']:
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            response.close()
