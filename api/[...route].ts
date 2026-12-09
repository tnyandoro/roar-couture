import cors from 'cors'
import express from 'express'
import { createClient } from '@supabase/supabase-js'

const app = express()
const allowedOrigin = process.env.FRONTEND_URL

app.use(cors({
  origin(origin, callback) {
    const isLocalDevelopment = process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || '')
    const isVercelPreview = /^https:\/\/[a-z0-9-]+--[a-z0-9-]+\.vercel\.app$/.test(origin || '')
    if (!origin || origin === allowedOrigin || isLocalDevelopment || isVercelPreview) {
      callback(null, true)
      return
    }
    callback(new Error('Origin not allowed by CORS'))
  },
}))
app.use(express.json({ limit: '1mb' }))

const supabaseUrl = process.env.SUPABASE_URL
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null

app.get(['/health', '/api/health'], (_req, res) => {
  res.json({ status: 'ok', service: 'roar-couture-api', databaseConfigured: Boolean(supabase) })
})

app.get(['/products', '/api/products'], async (_req, res) => {
  if (!supabase) {
    res.status(503).json({ error: 'Product catalogue is not configured yet.' })
    return
  }

  const { data, error } = await supabase
    .from('products')
    .select('id, slug, name, description, price_cents, currency, images, is_active, created_at, product_variants(id, size, sku, stock_quantity, is_active)')
    .eq('is_active', true)
    .eq('product_variants.is_active', true)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Product catalogue query failed:', error.message)
    res.status(500).json({ error: 'Unable to load products right now.' })
    return
  }

  res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
  res.json({ data })
})

app.use((_req, res) => res.status(404).json({ error: 'Not found' }))

export default app
