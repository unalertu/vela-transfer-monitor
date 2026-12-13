import React, { useEffect, useState } from 'react'
import {
  LayoutGrid,
  ArrowLeftRight,
  Users,
  ShieldCheck,
  UserRound,
  SquareTerminal,
  Activity,
  Copy,
  Check,
  RefreshCw,
  Eye,
  EyeOff,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  CircleHelp,
} from 'lucide-react'
import { Avatar, Modal, Receipt, Transfers, money, date } from './ui'
import Send from './Send'
import { Evaluation, ReviewBoard } from './Analysis'

async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!response.headers.get('Content-Type')?.includes('json'))
    throw new Error('Server unavailable. Refresh to check recent transfers.')
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

function Balance({ person }) {
  const [visible, setVisible] = useState(true)
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(person.account_no)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      window.prompt('Account number', person.account_no)
    }
  }
  return (
    <section className="balance">
      <svg className="waves" viewBox="0 0 640 220" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 44 }, (_, i) => (
          <path
            key={i}
            d={
              'M ' +
              (105 + i * 5) +
              ' 265 C ' +
              (350 + i * 7) +
              ' ' +
              (220 - i * 7) +
              ' ' +
              (400 + i * 6) +
              ' ' +
              (115 + i * 4) +
              ' 700 ' +
              (-125 + i * 6)
            }
          />
        ))}
      </svg>
      <div className="balance-title">
        Available balance
        <button
          onClick={() => setVisible(!visible)}
          aria-label={visible ? 'Hide balance' : 'Show balance'}
        >
          {visible ? <Eye size={17} /> : <EyeOff size={17} />}
        </button>
      </div>
      <div className="total">{visible ? money(person.balance) : '₺ ••••••'}</div>
      <div className="account">
        {person.account_no}
        <button onClick={copy} aria-label="Copy account number">
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </button>
        {copied && <small>Copied</small>}
      </div>
      <span className="currency">TRY</span>
    </section>
  )
}

function CashFlow({ rows }) {
  const week = rows.filter((r) => Date.now() - Date.parse(r.created_at) < 7 * 86400000)
  function total(out) {
    return (
      week
        .filter((r) => (r.sender_id === 1) === out)
        .reduce((acc, r) => acc + Math.round(100 * Number(r.amount)), 0) / 100
    )
  }
  return (
    <section className="panel flow">
      <div className="flex">
        <h2>Cash flow</h2>
        <small>Last 7 days</small>
      </div>
      <div className="totals">
        <div>
          <span>
            <ArrowDownLeft />
            Received
          </span>
          <b>{money(total(false))}</b>
        </div>
        <div>
          <span>
            <ArrowUpRight />
            Sent
          </span>
          <b>{money(total(true))}</b>
        </div>
      </div>
    </section>
  )
}

function Contacts({ contacts, choose }) {
  return (
    <div className="contacts">
      {contacts.map((p) => (
        <button key={p.id} className="panel" onClick={() => choose(p.id)}>
          <Avatar person={p} />
          <span>
            <b>{p.full_name}</b>
            <small>{p.account_no}</small>
          </span>
          <ArrowRight size={17} />
        </button>
      ))}
    </div>
  )
}

const pages = { Overview: LayoutGrid, Transfers: ArrowLeftRight, Contacts: Users, Model: Activity }

export default function Dashboard() {
  const [data, setData] = useState()
  const [admin, setAdmin] = useState(false)
  const [page, setPage] = useState('Overview')
  const [selected, setSelected] = useState(2)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const [help, setHelp] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  async function refresh() {
    setRefreshing(true)
    try {
      setData(await api('dashboard'))
      setError('')
    } catch (e) {
      setError(e.message)
    } finally {
      setRefreshing(false)
    }
  }
  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  function go(name) {
    setDetail(null)
    setPage(name)
    window.scrollTo(0, 0)
  }
  function changeView(next) {
    setAdmin(next)
    go('Overview')
    refresh()
  }
  async function submit(form) {
    const receipt = await api('transfers', 'POST', form)
    await refresh()
    setDetail(receipt)
  }
  async function review(status, note) {
    setReviewing(true)
    try {
      await api('alerts/' + detail.id, 'PATCH', { status, note })
      await refresh()
      setDetail(null)
    } catch (e) {
      setDetail(null)
      setError(e.message)
    } finally {
      setReviewing(false)
    }
  }

  if (!data)
    return (
      <div className="loading">
        {error || 'Opening Vela…'}
        <button className="secondary" onClick={refresh}>
          Retry
        </button>
      </div>
    )
  const person = data.accounts.find((p) => p.id === data.account_id)
  const contacts = data.accounts.filter((p) => p.id !== person.id)
  const user = admin ? { id: 5, full_name: 'Alex Morgan' } : person
  const rows = admin
    ? data.transfers
    : data.transfers.filter((r) => r.sender_id === person.id || r.recipient_id === person.id)
  const visiblePages = ['Overview', 'Transfers', admin ? 'Model' : 'Contacts']
  const title =
    page === 'Overview'
      ? admin
        ? 'Transfer monitoring'
        : 'Overview'
      : page === 'Model'
        ? 'Model evaluation'
        : page
  return (
    <div className="app">
      <aside>
        <div className="logo">
          <img src="/vela.svg" alt="" />
          Vela
        </div>
        <nav>
          <div className="eyebrow">Workspace</div>
          {visiblePages.map((name) => {
            const Icon = pages[name]
            return (
              <button key={name} onClick={() => go(name)} className={page === name ? 'active' : ''}>
                <Icon />
                {name}
              </button>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <button onClick={() => setHelp(true)}>
            <CircleHelp />
            Demo guide
          </button>
          <a href="/docs" target="_blank" rel="noreferrer">
            <SquareTerminal />
            API docs <ArrowUpRight size={15} />
          </a>
          <div className="profile">
            <Avatar person={user} />
            <span>
              <b>{user.full_name}</b>
              <small>{admin ? 'Administrator' : 'Personal account'}</small>
            </span>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <div className="simulation">
            <i />
            Simulation
          </div>
          <div className="switch">
            <button className={!admin ? 'on' : ''} onClick={() => changeView(false)}>
              <UserRound />
              Customer
            </button>
            <button className={admin ? 'on' : ''} onClick={() => changeView(true)}>
              <ShieldCheck />
              Admin
            </button>
          </div>
          <button className="icon refresh" aria-label="Refresh" onClick={refresh}>
            <RefreshCw className={refreshing ? 'spin' : ''} size={18} />
          </button>
          <button
            className="icon mobile-help"
            aria-label="Demo guide"
            onClick={() => setHelp(true)}
          >
            <CircleHelp />
          </button>
        </header>
        <div className="content">
          <div className="flex heading">
            <h1>{title}</h1>
            <span>
              {date(Date.now(), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </span>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {page === 'Overview' && !admin && (
            <div className="grid dashboard">
              <Balance person={person} />
              <div className="stack right">
                <Send
                  account={person}
                  contacts={contacts}
                  selected={selected}
                  select={setSelected}
                  submit={submit}
                />
                <CashFlow rows={rows} />
              </div>
              <Transfers
                title="Recent transfers"
                rows={rows.slice(0, 6)}
                people={data.accounts}
                open={setDetail}
                more={() => go('Transfers')}
              />
            </div>
          )}
          {page === 'Overview' && admin && <ReviewBoard data={data} go={go} open={setDetail} />}
          {page === 'Transfers' && (
            <Transfers
              key={String(admin)}
              title="Transfer history"
              filters
              rows={rows}
              people={data.accounts}
              open={setDetail}
              admin={admin}
            />
          )}
          {page === 'Contacts' && (
            <Contacts
              contacts={contacts}
              choose={(id) => {
                setSelected(id)
                go('Overview')
              }}
            />
          )}
          {page === 'Model' && <Evaluation metrics={data.metrics} />}
        </div>
      </main>
      {detail && (
        <Modal title="Transfer details" close={() => setDetail(null)}>
          <Receipt
            row={detail}
            data={data}
            admin={admin}
            review={review}
            reviewing={reviewing}
            audit={() => {
              setAdmin(true)
              setPage('Transfers')
            }}
          />
        </Modal>
      )}
      {help && (
        <Modal title="Demo guide" close={() => setHelp(false)}>
          <div className="guide">
            <p>
              All accounts and funds are fictional. The two views share the same local database.
            </p>
            <h3>1. Send a transfer</h3>
            <p>
              In Customer, send Ece ₺500 and then ₺18,000. Confirm each transfer and note its ID.
            </p>
            <h3>2. Compare the scores</h3>
            <p>
              Open Admin → Transfers. Find each ID and compare its score with the threshold. Flagged
              transfers appear in the review queue.
            </p>
            <h3>3. Review a flag</h3>
            <p>
              Add a note and escalate the large transfer. Find it under Decision history. Clearing
              an alert adds it to the sender's profile. Neither action reverses a transfer. Compare
              IF-1 and IF-2 in Model.
            </p>
            <a className="text-link" href="/docs" target="_blank" rel="noreferrer">
              Explore the API <ArrowUpRight size={16} />
            </a>
          </div>
        </Modal>
      )}
    </div>
  )
}
