"""Compare two plans for the same training profile, without altering any data."""
import os
from statistics import median
import psycopg

query = """EXPLAIN (ANALYZE, FORMAT JSON)
           SELECT avg(amount) FROM samples WHERE split='train' AND sender_id=1"""

with psycopg.connect(os.environ['DATABASE_URL']) as db:
    results = {'planner': [], 'sequential': []}
    for i in range(32):
        for mode, items in results.items():
            setting = 'on' if mode == 'planner' else 'off'
            for option in ['enable_indexscan','enable_bitmapscan','enable_indexonlyscan']:
                db.execute(f'SET LOCAL {option} TO {setting}')
            plan = db.execute(query).fetchone()[0][0]
            if i == 0:
                print(mode, plan['Plan']['Plans'][0]['Node Type'])
            if i >= 2:
                items.append(plan['Execution Time'])
    for mode, items in results.items():
        print(mode, 'median of 30:', round(median(items),4), 'ms')
