import { useCallback, useEffect, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ArrowLeft, LogOut, RefreshCw, ShieldCheck } from 'lucide-react'
import './admin-orders.css'

type OrderItem = {
  id: string
  product_name: string
  product_slug: string
  size: string
  sku: string | null
  image_url: string | null
  unit_price_cents: number
  quantity: number
  line_total_cents: number
}
type Order = {
  id: string
  order_number: string
  status: 'pending_payment' | 'paid' | 'payment_failed' | 'cancelled' | 'expired' | 'fulfilled'
  customer_name: string
  customer_email: string
  customer_phone: string
  shipping_address: Record<string, unknown>
  currency: 'USD' | 'ZAR'
  subtotal_cents: number
  total_cents: number
  reservation_expires_at: string
  paid_at: string | null
  created_at: string
  order_items: OrderItem[]
}
type Filter = 'all' | Order['status']

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase: SupabaseClient | null = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null
const apiBase = import.meta.env.VITE_API_BASE_URL || '/api'
const filters: Filter[] = ['all', 'pending_payment', 'paid', 'payment_failed', 'cancelled', 'expired', 'fulfilled']
const money = (cents: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
const date = (value: string) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const label = (status: string) => status.replaceAll('_', ' ')

export default function AdminOrders() {
  const [session, setSession] = useState<Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getSession']>>['data']['session']>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [orders, setOrders] = useState<Order[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession))
    return () => listener.subscription.unsubscribe()
  }, [])

  const request = useCallback(async () => {
    if (!session?.access_token) return
    setLoading(true)
    setError('')
    try {
      const query = filter === 'all' ? '' : `?status=${encodeURIComponent(filter)}`
      const response = await fetch(`${apiBase}/admin/orders${query}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      })
      const body = await response.json().catch(() => ({})) as { data?: Order[]; error?: string }
      if (!response.ok) throw new Error(body.error || 'Unable to load orders.')
      setOrders(body.data || [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load orders.')
    } finally {
      setLoading(false)
    }
  }, [session, filter])

  useEffect(() => { if (session) request() }, [session, request])

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase) { setError('Admin sign-in is not configured.'); return }
    setError('')
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password })
    if (authError) setError(authError.message)
    else setSession(data.session)
  }

  const signOut = async () => {
    await supabase?.auth.signOut()
    setSession(null)
    setOrders([])
  }

  const address = (value: Record<string, unknown>) => Object.values(value || {}).filter((part) => typeof part === 'string' && part.trim()).join(', ')

  if (!session) return <main className="orders-login"><form onSubmit={signIn}>
    <ShieldCheck size={26} /><p className="orders-eyebrow">ROAR COUTURE · SECURE ACCESS</p>
    <h1>Order <em>management.</em></h1><p>Sign in with your administrator account to review orders.</p>
    {error && <div className="orders-error">{error}</div>}
    <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="username" /></label>
    <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" /></label>
    <button className="orders-primary" type="submit">SIGN IN</button>
    <a href="/admin">BACK TO CATALOGUE ADMIN</a>
  </form></main>

  return <main className="orders-page">
    <header className="orders-topbar"><a href="/admin"><ArrowLeft size={16}/> CATALOGUE ADMIN</a><span>ROAR COUTURE</span><button onClick={signOut}><LogOut size={15}/> SIGN OUT</button></header>
    <div className="orders-content">
      <div className="orders-heading"><div><p className="orders-eyebrow">COMMERCE · ADMINISTRATION</p><h1>Order <em>management.</em></h1><p>Review customer orders, line-item snapshots and stock reservation deadlines.</p></div>
        <button className="orders-refresh" onClick={() => request()} disabled={loading}><RefreshCw size={15}/> {loading ? 'REFRESHING…' : 'REFRESH'}</button>
      </div>
      <div className="orders-notice"><ShieldCheck size={17}/><span>Read-only order view. Payment processing and order status changes are intentionally disabled until Linkwa is integrated and verified.</span></div>
      <nav className="orders-filters" aria-label="Filter orders">{filters.map((status) => <button key={status} className={filter === status ? 'selected' : ''} onClick={() => setFilter(status)}>{status === 'all' ? 'ALL ORDERS' : label(status).toUpperCase()}</button>)}</nav>
      {error && <div className="orders-error">{error}</div>}
      {message && <div className="orders-message">{message}</div>}
      {loading && orders.length === 0 ? <div className="orders-empty">Loading orders…</div> : orders.length === 0 ? <div className="orders-empty"><h2>No orders to show.</h2><p>Orders will appear here once the server-side order flow is enabled.</p></div> :
        <section className="orders-list" aria-label="Orders">
          {orders.map((order) => <article className="orders-card" key={order.id}>
            <div className="orders-card-head"><div><span className="orders-number">{order.order_number}</span><span className={`orders-status status-${order.status}`}>{label(order.status)}</span></div><time>{date(order.created_at)}</time></div>
            <div className="orders-card-grid">
              <section><h3>CUSTOMER</h3><strong>{order.customer_name}</strong><a href={`mailto:${order.customer_email}`}>{order.customer_email}</a><a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a><p>{address(order.shipping_address)}</p></section>
              <section><h3>ORDER TOTAL</h3><strong className="orders-total">{money(order.total_cents, order.currency)}</strong><p>{order.order_items.reduce((sum, item) => sum + item.quantity, 0)} items · {order.currency}</p><p>Subtotal {money(order.subtotal_cents, order.currency)}</p></section>
              <section><h3>RESERVATION</h3><strong>{order.status === 'pending_payment' ? 'Pending payment' : label(order.status)}</strong><p>Expires: {date(order.reservation_expires_at)}</p>{order.paid_at && <p>Paid: {date(order.paid_at)}</p>}</section>
            </div>
            <div className="orders-items"><h3>ITEMS · {order.order_items.length}</h3>{order.order_items.map((item) => <div className="orders-item" key={item.id}>
              {item.image_url ? <img src={item.image_url} alt="" /> : <div className="orders-item-placeholder" />}
              <div><strong>{item.product_name}</strong><span>{item.size}{item.sku ? ` · ${item.sku}` : ''} · Qty {item.quantity}</span></div>
              <span>{money(item.line_total_cents, order.currency)}</span>
            </div>)}</div>
          </article>)}
        </section>}
      <p className="orders-footnote">Showing the latest {orders.length} orders. Customer and order information is visible only to authorised administrators.</p>
    </div>
  </main>
}
