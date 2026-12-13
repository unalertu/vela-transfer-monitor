import React from 'react'
import { Activity, ShieldAlert, ArrowLeftRight, CircleCheck, ArrowUpRight } from 'lucide-react'
import { Transfers, Info, money, day, clock, number } from './ui'

const pct = (n) => (n * 100).toFixed(1) + '%'

export function Performance({ metrics: m, expand }) {
  return (
    <section className="panel performance">
      <div className="flex">
        <h2>Model performance</h2>
        <Activity size={20} />
      </div>
      <p className="sub">
        Isolation Forest · {m.version} · {m.test.toLocaleString('en-US')} test samples
      </p>
      {['precision', 'recall', 'f1'].map((name) => (
        <div className="metric" key={name}>
          <div className="flex">
            <span>{name === 'f1' ? 'F1 score' : name}</span>
            <b>{pct(m[name])}</b>
          </div>
          <div className="track">
            <div style={{ width: pct(m[name]) }} />
          </div>
        </div>
      ))}
      {expand && (
        <button className="text-link" onClick={expand}>
          Evaluation details <ArrowUpRight size={17} />
        </button>
      )}
    </section>
  )
}

function WeeklyVolume({ days }) {
  const peak = Math.max(...days.map((d) => d.volume), 1)
  const [selected, select] = React.useState(6)
  const chosen = days[selected]
  return (
    <section className="panel">
      <div className="flex">
        <h2>Daily volume</h2>
        <small>Last 7 days · TRY</small>
      </div>
      <div className="bars">
        {days.map((d, i) => (
          <button
            key={d.day}
            aria-pressed={i === selected}
            onClick={() => select(i)}
            aria-label={d.day + ' · ' + money(d.volume)}
          >
            <span>
              <i style={{ height: (100 * d.volume) / peak + '%' }} />
            </span>
            {day(d.day)}
          </button>
        ))}
      </div>
      <div className="flex volume">
        <strong>{money(chosen.volume)}</strong>
        <small>
          {chosen.total} transfers · {chosen.flagged} flagged
        </small>
      </div>
    </section>
  )
}

function Profile({ data }) {
  const person = data.accounts.find((a) => a.id === data.account_id)
  const favorite = data.accounts.find((a) => a.id === person.favorite_id)
  return (
    <section className="panel">
      <h2>Sender profile</h2>
      <p className="sub">
        {person.full_name} ·{' '}
        {person.history_size
          ? 'Last ' + person.history_size + ' accepted sends'
          : 'Training average'}
      </p>
      <Info label="Average">{money(person.typical)}</Info>
      <Info label="Frequent recipient">{favorite?.full_name || '—'}</Info>
      <Info label="Frequent hour">
        {person.usual_hour == null ? '—' : String(person.usual_hour).padStart(2, '0') + ':00'}
      </Info>
      <Info label="Accepted today">{person.today_count}</Info>
      <small>
        Up to 20 normal or cleared transfers. Open and escalated alerts stay out of the average.
      </small>
    </section>
  )
}

export function ReviewBoard({ data, go, open }) {
  const rows = data.transfers
  const openRows = rows.filter((r) => r.status === 'Open')
  const reviewed = rows
    .filter((r) => r.reviewed_at)
    .sort((a, b) => Date.parse(b.reviewed_at) - Date.parse(a.reviewed_at))
  const count = rows.filter((r) => r.flagged).length
  return (
    <>
      <div className="statistics">
        <div>
          <ArrowLeftRight /> All transfers <strong>{rows.length}</strong>
        </div>
        <div>
          <ShieldAlert /> Open alerts <strong>{openRows.length}</strong>
        </div>
        <div>
          <CircleCheck /> Reviewed <strong>{reviewed.length}</strong>
        </div>
      </div>
      <div className="grid">
        <div className="stack">
          <Transfers
            title="Review queue"
            rows={openRows}
            people={data.accounts}
            admin
            open={open}
          />
          <WeeklyVolume days={data.days} />
          <section className="panel decisions">
            <h2>Decision history</h2>
            {!reviewed.length && (
              <p className="sub">Review an alert to record your first decision.</p>
            )}
            {reviewed.map((r) => (
              <button key={r.id} onClick={() => open(r)}>
                <span className="flex">
                  <b>
                    {number(r.id)} · {r.status}
                  </b>
                  <small>
                    {day(r.reviewed_at)}, {clock(r.reviewed_at)}
                  </small>
                </span>
                <span>{r.review_note || 'No note'}</span>
              </button>
            ))}
          </section>
          <Transfers
            title="Latest activity"
            rows={rows.slice(0, 5)}
            people={data.accounts}
            admin
            open={open}
            more={() => go('Transfers')}
          />
        </div>
        <div className="stack">
          <Profile data={data} />
          <section className="panel">
            <h2>Alert breakdown</h2>
            <p className="sub">All transfers · includes reviewed alerts</p>
            <div className="split">
              <div style={{ width: pct((rows.length - count) / (rows.length || 1)) }} />
            </div>
            <div className="flex legend">
              <b>{rows.length - count} normal</b>
              <b>{count} flagged</b>
            </div>
            <h3>Most flagged senders</h3>
            {data.top.map((r) => (
              <Info key={r.sender_id} label={r.sender}>
                {r.total}
              </Info>
            ))}
            {!count && <small>No flagged transfers yet.</small>}
          </section>
          <Performance metrics={data.metrics} expand={() => go('Model')} />
        </div>
      </div>
    </>
  )
}

export function Evaluation({ metrics: m }) {
  return (
    <div className="grid">
      <div className="stack">
        <section className="panel evaluation">
          <h2>Same test set, two models</h2>
          <table className="compare">
            <thead>
              <tr>
                <th>Model</th>
                <th>Precision</th>
                <th>Recall</th>
                <th>F1</th>
              </tr>
            </thead>
            <tbody>
              {[m.baseline, m].map((model) => (
                <tr key={model.version}>
                  <th>{model.version}</th>
                  <td>{pct(model.precision)}</td>
                  <td>{pct(model.recall)}</td>
                  <td>{pct(model.f1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub">
            False alerts changed from {m.baseline.fp} to {m.fp}. Missed anomalies changed from{' '}
            {m.baseline.fn} to {m.fn}.
          </p>
          <h2>{m.version} test results</h2>
          <p className="sub">
            The model trained on {m.train.toLocaleString('en-US')} synthetic examples. Labels are
            used only to evaluate a separate test set.
          </p>
          <table>
            <thead>
              <tr>
                <th>Actual label</th>
                <th>Flagged</th>
                <th>Normal</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Unusual</th>
                <td>{m.tp}</td>
                <td>{m.fn} missed</td>
              </tr>
              <tr>
                <th>Normal</th>
                <td>{m.fp} false alerts</td>
                <td>{m.tn}</td>
              </tr>
            </tbody>
          </table>
          <p className="sub">
            Live transfers do not change these results. A flag means the transfer needs review.
          </p>
        </section>
        <section className="panel evaluation">
          <h2>How a transfer is scored</h2>
          <p>
            IF-1 uses log(1 + amount), amount divided by the sender’s average and the share of the
            original balance. IF-2 adds the local hour, prior sends in one hour and whether the
            recipient is new.
          </p>
          <p>
            The experiment uses training averages. For a live send, the average follows up to 20
            accepted sends. The forest isolates unusual combinations more quickly. A score above the
            fitted threshold opens an alert.
          </p>
          <Info label="Decision threshold">{m.threshold.toFixed(4)}</Info>
          <Info label="Training contamination">3%</Info>
          <Info label="Trees">100</Info>
        </section>
      </div>
      <Performance metrics={m} />
    </div>
  )
}
