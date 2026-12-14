import cors from 'cors'
import express, { type NextFunction, type Request, type Response } from 'express'
import { createClient } from '@supabase/supabase-js'

const app = express()
const allowedOrigin = process.env.FRONTEND_URL

app.use(cors({
  origin(origin, callback) {
    const isLocalDevelopment = process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || '')
    const isVercelPreview = /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin || '')
    if (!origin || origin === allowedOrigin || isLocalDevelopment || isVercelPreview) {
      callback(null, true)
      return
    }
    callback(new Error('Origin not allowed by CORS'))
  },
}))
app.use(express.json({ limit: '7mb' }))

const supabaseUrl = process.env.SUPABASE_URL
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null

type AdminRequest = Request & { adminUserId?: string }

async function requireAdmin(req: AdminRequest, res: Response, next: NextFunction) {
  if (!supabase) {
    res.status(503).json({ error: 'Database is not configured.' })
    return
  }

  const token = req.header('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) {
    res.status(401).json({ error: 'Sign in with an administrator account to continue.' })
    return
  }

  const { data: authData, error: authError } = await supabase.auth.getUser(token)
  if (authError || !authData.user) {
    res.status(401).json({ error: 'Your session is invalid or has expired.' })
    return
  }

  const { data: admin, error: adminError } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', authData.user.id)
    .maybeSingle()

  if (adminError || !admin) {
    res.status(403).json({ error: 'This account is not authorised to manage the catalogue.' })
    return
  }

  req.adminUserId = authData.user.id
  next()
}

const productFields = 'id, slug, name, description, price_cents, currency, images, is_active, collection_id, created_at, updated_at, collections(id, slug, name), product_variants(id, size, sku, stock_quantity, reserved_quantity, is_active)'

async function expirePendingReservations() {
  if (!supabase) return new Error('Database is not configured.')

  const deployed = await supabase.rpc('expire_pending_store_orders')
  if (!deployed.error) return null

  const missingFunction = deployed.error.code === 'PGRST202'
    || deployed.error.code === '42883'
    || /could not find the function|function .* does not exist/i.test(deployed.error.message)

  if (!missingFunction) return deployed.error

  const current = await supabase.rpc('expire_pending_orders')
  return current.error
}

app.get(['/health', '/api/health'], (_req, res) => {
  res.json({ status: 'ok', service: 'roar-couture-api', databaseConfigured: Boolean(supabase) })
})

app.get(['/collections', '/api/collections'], async (_req, res) => {
  if (!supabase) { res.status(503).json({ error: 'Product catalogue is not configured yet.' }); return }
  const { data, error } = await supabase.from('collections').select('id, slug, name, description, image_url, sort_order').eq('is_active', true).order('sort_order', { ascending: true })
  if (error) { console.error('Collection query failed:', error.message); res.status(500).json({ error: 'Unable to load collections right now.' }); return }
  res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
  res.json({ data })
})

app.get(['/catalogue', '/api/catalogue'], async (_req, res) => {
  if (!supabase) {
    res.status(503).json({ error: 'Product catalogue is not configured yet.' })
    return
  }

  // This public visual catalogue includes unpublished draft garments, but
  // does not make them purchasable. Checkout still validates active products
  // and active, in-stock size variants independently.
  const { data, error } = await supabase
    .from('products')
    .select('id, slug, name, description, price_cents, currency, images, is_active, collection_id, created_at, collections(id, slug, name), product_variants(id, size, stock_quantity, reserved_quantity, is_active)')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Public catalogue query failed:', error.message)
    res.status(500).json({ error: 'Unable to load the catalogue right now.' })
    return
  }

  res.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
  res.json({ data: data || [] })
})

app.get(['/products', '/api/products'], async (req, res) => {
  if (!supabase) {
    res.status(503).json({ error: 'Product catalogue is not configured yet.' })
    return
  }

  const expiryError = await expirePendingReservations()
  if (expiryError) {
    console.error('Expired reservation cleanup failed:', expiryError.message)
    res.status(503).json({ error: 'Inventory availability is temporarily unavailable.' })
    return
  }

  const { data, error } = await supabase
    .from('products')
    .select(productFields)
    .eq('is_active', true)
    .eq('product_variants.is_active', true)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Product catalogue query failed:', error.message)
    res.status(500).json({ error: 'Unable to load products right now.' })
    return
  }

  res.set('Cache-Control', 'no-store')
  res.json({ data })
})

app.post(['/orders', '/api/orders'], async (req, res) => {
  if (process.env.ORDERS_ENABLED !== 'true') {
    res.status(503).json({ error: 'Online ordering is not available yet.' })
    return
  }

  if (!supabase) {
    res.status(503).json({ error: 'Order service is not configured.' })
    return
  }

  const idempotencyKey = req.header('idempotency-key') || ''
  const { customer_name, customer_email, customer_phone, shipping_address = {}, items } = req.body ?? {}
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (!uuidPattern.test(idempotencyKey)
    || typeof customer_name !== 'string' || customer_name.trim().length < 2 || customer_name.trim().length > 120
    || typeof customer_email !== 'string' || customer_email.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email.trim())
    || typeof customer_phone !== 'string' || customer_phone.trim().length < 5 || customer_phone.trim().length > 30
    || !shipping_address || typeof shipping_address !== 'object' || Array.isArray(shipping_address)
    || !Array.isArray(items) || items.length < 1 || items.length > 20
    || items.some((item: { variant_id?: unknown; quantity?: unknown }) =>
      typeof item.variant_id !== 'string' || !uuidPattern.test(item.variant_id)
      || !Number.isSafeInteger(item.quantity) || Number(item.quantity) < 1 || Number(item.quantity) > 10)
    || new Set(items.map((item: { variant_id: string }) => item.variant_id)).size !== items.length) {
    res.status(400).json({ error: 'Provide valid contact details, an idempotency key and 1–20 unique product sizes.' })
    return
  }

  const expiryError = await expirePendingReservations()
  if (expiryError) {
    console.error('Expired reservation cleanup failed:', expiryError.message)
    res.status(503).json({ error: 'Inventory availability is temporarily unavailable.' })
    return
  }

  const customer = {
    full_name: customer_name.trim(),
    email: customer_email.trim().toLowerCase(),
    phone: customer_phone.trim(),
    shipping_address,
  }
  const orderItems = items.map((item: { variant_id: string; quantity: number }) => ({
    variant_id: item.variant_id,
    quantity: item.quantity,
  }))

  let { data, error } = await supabase.rpc('create_store_order', {
    p_idempotency_key: idempotencyKey,
    p_customer: customer,
    p_items: orderItems,
  })

  const missingOrderFunction = error?.code === 'PGRST202'
    || error?.code === '42883'
    || /could not find the function|function .* does not exist/i.test(error?.message || '')

  if (missingOrderFunction) {
    ;({ data, error } = await supabase.rpc('create_pending_order', {
      p_customer_name: customer.full_name,
      p_customer_email: customer.email,
      p_customer_phone: customer.phone,
      p_shipping_address: customer.shipping_address,
      p_items: orderItems,
      p_idempotency_key: idempotencyKey,
    }))
  }

  if (error || !data) {
    const message = error?.message || ''
    console.error('Order creation failed:', error?.code, message)
    const unavailable = /stock|available|size/i.test(message)
    const invalid = /invalid|different currencies|quantity|idempotency|details/i.test(message)
    res.status(unavailable ? 409 : invalid ? 400 : 500).json({
      error: unavailable
        ? 'One or more selected sizes are no longer available. Please refresh your bag.'
        : invalid
          ? 'The order details could not be validated.'
          : 'Unable to create the order right now.',
    })
    return
  }

  const order = data as { created?: boolean }
  res.status(order.created ? 201 : 200).json({ data: order })
})

app.get(['/admin/orders', '/api/admin/orders'], requireAdmin, async (req, res) => {
  const allowedStatuses = ['pending_payment', 'paid', 'payment_failed', 'cancelled', 'expired', 'fulfilled']
  const status = typeof req.query.status === 'string' ? req.query.status : ''
  if (status && !allowedStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid order status filter.' })
    return
  }

  const requestedLimit = Number.parseInt(String(req.query.limit || '50'), 10)
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50
  const loadOrders = (expiryField: string) => {
    let query = supabase!
      .from('orders')
      .select(`id, order_number, status, customer_name, customer_email, customer_phone, shipping_address, currency, subtotal_cents, total_cents, ${expiryField}, paid_at, created_at, updated_at, order_items(id, product_name, product_slug, size, sku, unit_price_cents, quantity, line_total_cents)`, { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(limit)

    if (status) query = query.eq('status', status)
    return query
  }

  let { data, error, count } = await loadOrders('reservation_expires_at:expires_at')
  const missingExpiryColumn = error?.code === 'PGRST204'
    || error?.code === '42703'
    || /expires_at.*does not exist|could not find.*expires_at/i.test(error?.message || '')

  if (missingExpiryColumn) {
    ;({ data, error, count } = await loadOrders('reservation_expires_at'))
  }
  if (error) {
    console.error('Admin order query failed:', error.message)
    res.status(500).json({ error: 'Unable to load orders right now.' })
    return
  }

  res.set('Cache-Control', 'no-store')
  res.json({ data: data || [], count: count || 0 })
})

app.get(['/admin/products', '/api/admin/products'], requireAdmin, async (_req, res) => {
  const { data, error } = await supabase!
    .from('products')
    .select(productFields)
    .order('created_at', { ascending: false })

  if (error) {
    res.status(500).json({ error: 'Unable to load the product catalogue.' })
    return
  }
  res.set('Cache-Control', 'no-store')
  res.json({ data })
})

app.post(['/admin/products', '/api/admin/products'], requireAdmin, async (req, res) => {
  const { slug, name, description = null, price_cents, currency = 'USD', images = [], is_active = false, collection_id = null, variants = [] } = req.body ?? {}
  if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    || typeof name !== 'string' || !name.trim()
    || !Number.isSafeInteger(price_cents) || price_cents < 0
    || !['USD', 'ZAR'].includes(currency)
    || !Array.isArray(images) || !images.every((image: unknown) => typeof image === 'string')
    || !Array.isArray(variants)
    || variants.some((variant: { size?: unknown; stock_quantity?: unknown }) =>
      typeof variant.size !== 'string' || !variant.size.trim()
      || !Number.isSafeInteger(variant.stock_quantity) || Number(variant.stock_quantity) < 0)) {
    res.status(400).json({ error: 'Provide a valid slug, name, price, currency, images and variants.' })
    return
  }

  const { data: product, error } = await supabase!
    .from('products')
    .insert({ slug, name: name.trim(), description, price_cents, currency, images, is_active, collection_id: collection_id || null })
    .select('id')
    .single()

  if (error || !product) {
    res.status(400).json({ error: error?.code === '23505' ? 'A product with that slug already exists.' : 'Unable to create the product.' })
    return
  }

  const rows = variants.map((variant: { size: string; sku?: string | null; stock_quantity: number; is_active?: boolean }) => ({
    product_id: product.id,
    size: variant.size.trim(),
    sku: variant.sku || null,
    stock_quantity: variant.stock_quantity,
    is_active: variant.is_active ?? true,
  }))

  if (rows.length) {
    const { error: variantError } = await supabase!.from('product_variants').insert(rows)
    if (variantError) {
      await supabase!.from('products').delete().eq('id', product.id)
      res.status(400).json({ error: 'Product variants were invalid; no product was saved.' })
      return
    }
  }

  const { data: saved } = await supabase!.from('products').select(productFields).eq('id', product.id).single()
  res.status(201).json({ data: saved })
})

app.patch(['/admin/products/:id', '/api/admin/products/:id'], requireAdmin, async (req, res) => {
  const { id } = req.params
  const allowed = ['slug', 'name', 'description', 'price_cents', 'currency', 'images', 'is_active', 'collection_id']
  const changes: Record<string, unknown> = {}
  for (const field of allowed) {
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, field)) changes[field] = req.body[field]
  }
  if ('price_cents' in changes && (!Number.isSafeInteger(changes.price_cents) || Number(changes.price_cents) < 0)) {
    res.status(400).json({ error: 'price_cents must be a non-negative integer.' })
    return
  }
  if ('currency' in changes && !['USD', 'ZAR'].includes(String(changes.currency))) {
    res.status(400).json({ error: 'Currency must be USD or ZAR.' })
    return
  }
  if ('slug' in changes && (typeof changes.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(changes.slug))) {
    res.status(400).json({ error: 'Slug must contain lowercase letters, numbers and hyphens.' })
    return
  }
  if ('name' in changes && (typeof changes.name !== 'string' || !changes.name.trim())) {
    res.status(400).json({ error: 'Product name cannot be empty.' })
    return
  }

  if (Array.isArray(req.body?.variants)) {
    const variants = req.body.variants as Array<{ size: string; stock_quantity: number; is_active?: boolean }>
    if (variants.some((variant) => typeof variant.size !== 'string' || !variant.size.trim()
      || !Number.isSafeInteger(variant.stock_quantity) || variant.stock_quantity < 0)) {
      res.status(400).json({ error: 'Each variant needs a size and non-negative integer stock quantity.' })
      return
    }

    const { data: currentVariants, error: currentVariantsError } = await supabase!
      .from('product_variants')
      .select('size, reserved_quantity')
      .eq('product_id', id)
    if (currentVariantsError) {
      res.status(500).json({ error: 'Unable to verify existing stock reservations.' })
      return
    }

    const requestedBySize = new Map(variants.map((variant) => [variant.size.trim(), variant]))
    const conflicts = (currentVariants || []).filter((current) => {
      const reserved = Number(current.reserved_quantity) || 0
      if (reserved <= 0) return false
      const replacement = requestedBySize.get(current.size)
      return !replacement || replacement.is_active === false || replacement.stock_quantity < reserved
    })
    if (conflicts.length) {
      res.status(409).json({
        error: 'Stock cannot be reduced below quantities reserved for pending orders. Keep each reserved size active and its stock at or above the reserved quantity.',
      })
      return
    }
  }

  if (Object.keys(changes).length) {
    const { error } = await supabase!.from('products').update(changes).eq('id', id)
    if (error) {
      res.status(400).json({ error: 'Unable to update the product.' })
      return
    }
  }

  if (Array.isArray(req.body?.variants)) {
    const variants = req.body.variants as Array<{ size: string; sku?: string | null; stock_quantity: number; is_active?: boolean }>
    if (variants.some((variant) => typeof variant.size !== 'string' || !variant.size.trim()
      || !Number.isSafeInteger(variant.stock_quantity) || variant.stock_quantity < 0)) {
      res.status(400).json({ error: 'Each variant needs a size and non-negative integer stock quantity.' })
      return
    }

    const { error: deactivateError } = await supabase!.from('product_variants').update({ is_active: false }).eq('product_id', id)
    if (deactivateError) {
      res.status(400).json({ error: 'Unable to prepare the variant update.' })
      return
    }
    if (variants.length) {
      const rows = variants.map((variant) => ({
        product_id: id,
        size: variant.size.trim(),
        sku: variant.sku || null,
        stock_quantity: variant.stock_quantity,
        is_active: variant.is_active ?? true,
      }))
      const { error } = await supabase!.from('product_variants').upsert(rows, { onConflict: 'product_id,size' })
      if (error) {
        res.status(400).json({ error: 'Unable to update product sizes and stock.' })
        return
      }
    }
  }

  const { data, error } = await supabase!.from('products').select(productFields).eq('id', id).single()
  if (error) {
    res.status(404).json({ error: 'Product not found.' })
    return
  }
  res.json({ data })
})

app.delete(['/admin/products/:id', '/api/admin/products/:id'], requireAdmin, async (req, res) => {
  const { error } = await supabase!.from('products').update({ is_active: false }).eq('id', req.params.id)
  if (error) {
    res.status(400).json({ error: 'Unable to archive the product.' })
    return
  }
  await supabase!.from('product_variants').update({ is_active: false }).eq('product_id', req.params.id)
  res.status(204).end()
})

app.get(['/admin/product-images', '/api/admin/product-images'], requireAdmin, async (_req, res) => {
  const { data, error } = await supabase!.storage.from('product-images').list('catalogue', {
    limit: 100,
    offset: 0,
    sortBy: { column: 'name', order: 'asc' },
  })
  if (error) {
    console.error('Product image library query failed:', error.message)
    res.status(500).json({ error: 'Unable to load the product image library.' })
    return
  }

  const images = (data || [])
    .filter((file) => Boolean(file.id))
    .map((file) => {
      const path = `catalogue/${file.name}`
      const { data: publicUrl } = supabase!.storage.from('product-images').getPublicUrl(path)
      return { name: file.name, path, url: publicUrl.publicUrl }
    })
  res.set('Cache-Control', 'no-store')
  res.json({ data: images })
})

app.post(['/admin/product-images', '/api/admin/product-images'], requireAdmin, async (req, res) => {
  const { filename, content_type, content_base64 } = req.body ?? {}
  const allowedTypes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
  }
  if (typeof content_type !== 'string' || !allowedTypes[content_type]
    || typeof content_base64 !== 'string' || typeof filename !== 'string') {
    res.status(400).json({ error: 'Provide a supported image and filename.' })
    return
  }

  const image = Buffer.from(content_base64, 'base64')
  if (!image.length || image.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Images must be smaller than 5 MB.' })
    return
  }

  const safeName = filename.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'product-image'
  const path = `${Date.now()}-${safeName}.${allowedTypes[content_type]}`
  const { error } = await supabase!.storage.from('product-images').upload(path, image, {
    contentType: content_type,
    upsert: false,
  })
  if (error) {
    res.status(500).json({ error: 'Unable to upload the product image.' })
    return
  }
  const { data } = supabase!.storage.from('product-images').getPublicUrl(path)
  res.status(201).json({ data: { path, url: data.publicUrl } })
})

app.use((_req, res) => res.status(404).json({ error: 'Not found' }))

export default app
