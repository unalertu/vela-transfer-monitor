import React, { useState } from 'react'
import { ArrowRight, ChevronDown, Check, ArrowUpRight } from 'lucide-react'
import { money, Avatar, Modal, Info } from './ui'

export default function Send({ contacts, account, selected, select, submit }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const recipient = contacts.find((p) => p.id === selected)
  const invalid = !/^\d{1,10}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0
  const warning =
    amount &&
    (invalid
      ? 'Use a positive amount with up to two decimals.'
      : Number(amount) > Number(account.balance)
        ? 'Insufficient balance.'
        : '')

  async function send() {
    if (busy) return
    setBusy(true)
    try {
      await submit({ recipient_id: selected, amount, note })
      setAmount('')
      setNote('')
      setConfirm(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel send">
      <div className="flex">
        <h2>Send money</h2>
        <div className="circle">
          <ArrowUpRight size={20} />
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setError('')
          setConfirm(true)
        }}
      >
        <div className="quick">
          {contacts.slice(0, 5).map((p) => (
            <button
              type="button"
              key={p.id}
              onClick={() => select(p.id)}
              className={selected === p.id ? 'picked' : ''}
            >
              <Avatar person={p} />
              {p.full_name.split(' ')[0]}
            </button>
          ))}
        </div>
        <label htmlFor="recipient">Recipient</label>
        <div className="selectbox">
          <select id="recipient" value={selected} onChange={(e) => select(Number(e.target.value))}>
            {contacts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} · {p.account_no.slice(-4)}
              </option>
            ))}
          </select>
          <ChevronDown size={17} />
        </div>
        <label htmlFor="amount">Amount</label>
        <div className="money-input">
          <span>₺</span>
          <input
            id="amount"
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(',', '.'))}
          />
          <b>TRY</b>
        </div>
        {warning && (
          <small className="error" role="alert">
            {warning}
          </small>
        )}
        <div className="chips">
          {[500, 2500, 18000].map((v) => (
            <button
              type="button"
              key={v}
              onClick={() => setAmount(String(v))}
              className={Number(amount) === v ? 'chosen' : ''}
            >
              ₺{v.toLocaleString('en-US')}
            </button>
          ))}
        </div>
        <label htmlFor="note">
          Note <span>(optional)</span>
        </label>
        <input
          id="note"
          maxLength={80}
          placeholder="What's this for?"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button className="primary" disabled={!!warning || invalid}>
          Review transfer <ArrowRight size={18} />
        </button>
      </form>
      {confirm && (
        <Modal
          title="Review transfer"
          close={() => {
            if (!busy) setConfirm(false)
          }}
        >
          <div className="receipt">
            <Avatar person={recipient} />
            <h3>{money(amount)}</h3>To {recipient.full_name}
          </div>
          <Info label="To account">{recipient.account_no}</Info>
          <Info label="Balance after transfer">
            {money(
              (Math.round(Number(account.balance) * 100) - Math.round(Number(amount) * 100)) / 100,
            )}
          </Info>
          {note && <Info label="Note">{note}</Info>}
          <p className="sub">This transfer uses simulated funds.</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy} onClick={send}>
            {busy ? 'Sending…' : 'Confirm transfer'} <Check size={18} />
          </button>
        </Modal>
      )}
    </section>
  )
}
