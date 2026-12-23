import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, LoaderCircle, LockKeyhole, MessageCircle } from 'lucide-react'
import { apiRequest } from '../api'

function mergeMessages(existing, incoming) {
  const messagesById = new Map()
  for (const message of [...existing, ...incoming]) {
    const key = message._id || `${message.createdAt}-${message.name}-${message.text}`
    messagesById.set(key, message)
  }
  return [...messagesById.values()]
    .sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt))
    .slice(-50)
}

export default function FanChat({ matchId, token, user, chatEvents, onNeedAuth }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef(null)
  const displayedMessages = useMemo(
    () => mergeMessages(messages, chatEvents),
    [chatEvents, messages],
  )

  useEffect(() => {
    let active = true
    apiRequest(`/matches/${encodeURIComponent(matchId)}/chat`)
      .then((result) => {
        if (active) setMessages((current) => mergeMessages(current, result.messages || []))
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
      })
    return () => {
      active = false
    }
  }, [matchId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [displayedMessages])

  async function sendMessage(event) {
    event.preventDefault()
    const cleanText = text.trim()
    if (!token) {
      onNeedAuth()
      return
    }
    if (!cleanText) return
    setPending(true)
    setError('')
    try {
      const result = await apiRequest(`/matches/${encodeURIComponent(matchId)}/chat`, {
        token,
        method: 'POST',
        body: { text: cleanText },
      })
      setMessages((current) => mergeMessages(current, [result.chat]))
      setText('')
    } catch (sendError) {
      setError(sendError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="chat-title" className="panel-card chat-card" id="community">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">THE CROWD</p>
          <h2 id="chat-title">Fan chat</h2>
        </div>
        <span className="icon-chip"><MessageCircle size={17} /></span>
      </div>

      <div aria-label="Live fan messages" aria-live="polite" className="chat-messages" role="log">
        {displayedMessages.length === 0 ? (
          <div className="empty-state h-full">
            <MessageCircle className="text-lime-300" size={25} />
            <p>It’s quiet in here.</p>
            <span>Be the first fan to say something.</span>
          </div>
        ) : displayedMessages.map((message) => (
          <article className="chat-message animate-message-in" key={message._id || `${message.createdAt}-${message.text}`}>
            <div className="chat-avatar">{(message.name || 'F').slice(0, 1).toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <strong className="truncate text-xs font-bold text-slate-200">{message.name}</strong>
                <time className="shrink-0 text-[10px] text-slate-600" dateTime={message.createdAt}>
                  {message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                </time>
              </div>
              <p className="mt-1 break-words text-sm leading-5 text-slate-400">{message.text}</p>
            </div>
          </article>
        ))}
        <div ref={bottomRef} />
      </div>

      {error && <p className="form-error mb-3" role="alert">{error}</p>}
      <form className="chat-compose" onSubmit={sendMessage}>
        <label className="sr-only" htmlFor="fan-message">Write a fan chat message</label>
        <input
          id="fan-message"
          maxLength={500}
          onChange={(event) => setText(event.target.value)}
          placeholder={user ? 'Say something about the match…' : 'Sign in to join the chat'}
          value={text}
        />
        <button
          aria-label={user ? 'Send message' : 'Sign in to chat'}
          className="chat-send"
          disabled={pending || (Boolean(user) && !text.trim())}
          type="submit"
        >
          {pending ? <LoaderCircle className="animate-spin" size={17} /> : user ? <ArrowUp size={18} /> : <LockKeyhole size={16} />}
        </button>
      </form>
      <p className="mt-2 text-[10px] text-slate-600">Keep it kind · 5 messages every 10 seconds</p>
    </section>
  )
}
