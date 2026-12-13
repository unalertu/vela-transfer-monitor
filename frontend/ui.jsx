import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  X,
  ChevronRight,
  Search,
  Check,
  ShieldAlert,
} from 'lucide-react'

export const money = (value) =>
  '₺' +
  Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
export const number = (id) => 'TR-' + String(id).padStart(5, '0')
export const date = (ts, options) =>
  new Date(ts).toLocaleString('en-GB', {
    timeZone: 'Europe/Istanbul',
    ...options,
  })
export const day = (ts) => date(ts, { day: 'numeric', month: 'short' })
export const clock = (ts) => date(ts, { hour: '2-digit', minute: '2-digit' })

export function Avatar({ person, direction }) {
  return (
    <span className={'avatar color' + (person.id % 7)}>
      {person.full_name
        .split(' ')
        .map((w) => w[0])
        .join('')}
      {direction && <i>{direction === 'out' ? <ArrowUpRight /> : <ArrowDownLeft />}</i>}
    </span>
  )
}

export function Modal({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-inner">
        <div className="flex">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Status({ row }) {
  return <span className={'status ' + (row.status || 'Normal')}>{row.status || 'Normal'}</span>
}

export function Transfers({ rows, people, admin, open, more, title, filters = false }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [onDate, setDate] = useState('')
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const choices = admin
    ? ['All', 'Open', 'Escalated', 'Cleared', 'Normal']
    : ['All', 'Sent', 'Received']
  const result = rows.filter((r) => {
    const type = admin ? r.status || 'Normal' : r.sender_id === 1 ? 'Sent' : 'Received'
    const text = [r.sender, r.recipient, number(r.id), r.note, r.amount].join(' ').toLowerCase()
    if (min && Number(r.amount) < Number(min)) return false
    if (max && Number(r.amount) > Number(max)) return false
    const localDate = date(r.created_at, { year: 'numeric', month: '2-digit', day: '2-digit' })
    if (onDate && localDate.split('/').reverse().join('-') !== onDate) return false
    return (filter === 'All' || type === filter) && text.includes(query.trim().toLowerCase())
  })

  return (
    <section className="panel history">
      <div className="flex section-head">
        <h2>{title}</h2>
        {more && (
          <button className="text-link" onClick={more}>
            View all <ArrowRight size={16} />
          </button>
        )}
      </div>
      {filters && (
        <div className="filters">
          <div className="search">
            <Search size={17} />
            <input
              aria-label="Search transfers"
              placeholder="Search by name, ID or note"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter transfers"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {choices.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
      )}
      {filters && (
        <div className="bounds">
          <label>
            Istanbul date
            <input type="date" value={onDate} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Min ₺
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="0"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </label>
          <label>
            Max ₺
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Any"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          </label>
          <button
            className="text-link"
            onClick={() => {
              setQuery('')
              setFilter('All')
              setMin('')
              setMax('')
              setDate('')
            }}
          >
            Reset
          </button>
        </div>
      )}
      {!result.length && (
        <div className="empty">
          {rows.length ? 'No matching transfers.' : 'No transfers to review.'}
        </div>
      )}
      {result.map((row) => {
        const out = row.sender_id === 1
        const other = people.find((a) => a.id === (out ? row.recipient_id : row.sender_id))
        return (
          <button key={row.id} className="transfer" onClick={() => open(row)}>
            <Avatar person={other} direction={out ? 'out' : 'in'} />
            <span className="row-name">
              <strong>{admin ? row.sender + ' → ' + row.recipient : other.full_name}</strong>
              <small>
                {admin
                  ? number(row.id) + ' · ' + day(row.created_at)
                  : row.note || (out ? 'Sent' : 'Received')}
              </small>
            </span>
            {admin ? (
              <Status row={row} />
            ) : (
              <span className="row-date">
                {day(row.created_at)}, {clock(row.created_at)}
              </span>
            )}
            <strong className={'amount ' + (!out && !admin ? 'plus' : '')}>
              {admin ? '' : out ? '−' : '+'}
              {money(row.amount)}
            </strong>
            <ChevronRight className="end" size={17} />
          </button>
        )
      })}
    </section>
  )
}

export function Info({ label, children }) {
  return (
    <div className="flex info">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  )
}

export function Receipt({ row, data, admin, review, reviewing, audit }) {
  const [note, setNote] = useState('')
  const typical = row.typical_amount
  return (
    <>
      <div className="receipt">
        {row.flagged ? <ShieldAlert color="#b56d21" /> : <Check color="#047862" />}
        <h3>{money(row.amount)}</h3>
        <span>
          {row.sender} → {row.recipient}
        </span>
      </div>
      <Info label="Transfer ID">{number(row.id)}</Info>
      <Info label="Date (Istanbul)">
        {day(row.created_at)}, {clock(row.created_at)}
      </Info>
      <Info label="Note">{row.note || '—'}</Info>
      {row.sender_id === data.account_id && (
        <>
          <Info label="Balance before">{money(row.balance_before)}</Info>
          <Info label="Balance after">{money(row.balance_before - row.amount)}</Info>
        </>
      )}
      <Info label="Status">
        {row.flagged ? 'Sent · ' + (row.status === 'Open' ? 'Under review' : row.status) : 'Sent'}
      </Info>
      {admin && (
        <div className="analysis">
          <strong>Isolation Forest · {row.model_version}</strong>
          <Info label="Anomaly score">{row.anomaly_score.toFixed(4)}</Info>
          <Info label="Threshold">{row.threshold.toFixed(4)}</Info>
          <Info label="Log of 1 + amount">{Math.log1p(Number(row.amount)).toFixed(3)}</Info>
          <Info label="Average at transfer">{money(typical)}</Info>
          <Info label="Amount / average">{(row.amount / typical).toFixed(2)}×</Info>
          <Info label="Share of balance">
            {((100 * row.amount) / row.balance_before).toFixed(2)}%
          </Info>
          {row.model_version === 'IF-2' && (
            <>
              <Info label="Hour in Istanbul">{String(row.hour_of_day).padStart(2, '0')}:00</Info>
              <Info label="Prior sends in 1 hour">{row.recent_count}</Info>
              <Info label="New recipient">{row.new_recipient ? 'Yes' : 'No'}</Info>
            </>
          )}
          <small>
            {row.flagged
              ? 'The score exceeded the threshold. A database trigger opened this alert.'
              : 'The score did not exceed the threshold.'}{' '}
            A score is not a fraud probability.
          </small>
        </div>
      )}
      {admin && row.reviewed_at && (
        <>
          <Info label="Reviewed">
            {day(row.reviewed_at)}, {clock(row.reviewed_at)}
          </Info>
          <Info label="Review note">{row.review_note || '—'}</Info>
        </>
      )}
      {admin && row.status === 'Open' && (
        <>
          <label className="decision">
            Review note (optional)
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={160}
              placeholder="Why are you making this decision?"
            />
          </label>
          <div className="action-row">
            <button
              className="secondary"
              disabled={reviewing}
              onClick={() => review('Cleared', note)}
            >
              Clear alert
            </button>
            <button
              className="primary"
              disabled={reviewing}
              onClick={() => review('Escalated', note)}
            >
              Escalate
            </button>
          </div>
        </>
      )}
      {!admin && (
        <button className="primary" onClick={audit}>
          View in admin <ArrowRight size={18} />
        </button>
      )}
    </>
  )
}
