import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ArrowLeft, ImagePlus, Images, LogOut, PackagePlus, Pencil, Plus, Save, ShieldCheck, Trash2, X } from 'lucide-react'
import './admin.css'

type Variant = { id?: string; size: string; sku: string | null; stock_quantity: number; reserved_quantity: number; is_active: boolean }
type Collection = { id: string; slug: string; name: string }
type Product = {
  id: string; slug: string; name: string; description: string | null; price_cents: number
  currency: 'USD' | 'ZAR'; images: string[]; is_active: boolean; collection_id: string | null; collections?: Collection | null; product_variants: Variant[]
}
type DraftVariant = { size: string; sku: string; stock: string }
type LibraryImage = { name: string; path: string; url: string }
type CatalogueEdit = {
  name: string; slug: string; description: string; price: string
  currency: 'USD' | 'ZAR'; collection_id: string
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase: SupabaseClient | null = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null
const apiBase = import.meta.env.VITE_API_BASE_URL || '/api'
const blankVariant = (): DraftVariant => ({ size: '', sku: '', stock: '0' })

function Admin() {
  const [session, setSession] = useState<Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getSession']>>['data']['session']>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [collections, setCollections] = useState<Collection[]>([])
  const [collectionId, setCollectionId] = useState('')
  const [editing, setEditing] = useState<Product | null>(null)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [currency, setCurrency] = useState<'USD' | 'ZAR'>('USD')
  const [images, setImages] = useState<string[]>([])
  const [showImageLibrary, setShowImageLibrary] = useState(false)
  const [libraryImages, setLibraryImages] = useState<LibraryImage[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [catalogueEdits, setCatalogueEdits] = useState<Record<string, CatalogueEdit>>({})
  const [catalogueVariants, setCatalogueVariants] = useState<Record<string, DraftVariant[]>>({})
  const [imageChecks, setImageChecks] = useState<Record<string, 'loaded' | 'failed'>>({})
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null)
  const [variants, setVariants] = useState<DraftVariant[]>([blankVariant()])
  const [active, setActive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession))
    return () => listener.subscription.unsubscribe()
  }, [])

  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!session?.access_token) throw new Error('Please sign in again.')
    const response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, ...init.headers },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: string }
      throw new Error(body.error || `Request failed (${response.status})`)
    }
    return response.status === 204 ? null : response.json()
  }, [session])

  const loadProducts = useCallback(async () => {
    const [productResult, collectionResponse] = await Promise.all([
      request('/admin/products') as Promise<{ data: Product[] }>,
      fetch(`${apiBase}/collections`).then(async (response) => {
        if (!response.ok) throw new Error('Unable to load collections.')
        return response.json() as Promise<{ data: Collection[] }>
      }),
    ])
    setProducts(productResult.data || [])
    setCollections(collectionResponse.data || [])
  }, [request])

  useEffect(() => {
    if (session) loadProducts().catch((reason: Error) => setError(reason.message))
  }, [session, loadProducts])

  useEffect(() => {
    setCatalogueEdits((current) => {
      const next = { ...current }
      products.filter((product) => product.images?.some((url) => url.includes('/catalogue/'))).forEach((product) => {
        if (!next[product.id]) next[product.id] = {
          name: product.name.startsWith('Catalogue draft ') ? '' : product.name,
          slug: product.slug.startsWith('catalogue-draft-') ? '' : product.slug,
          description: product.description || '',
          price: product.price_cents > 0 ? (product.price_cents / 100).toFixed(2) : '',
          currency: product.currency,
          collection_id: product.collection_id || '',
        }
      })
      return next
    })
  }, [products])

  useEffect(() => {
    setCatalogueVariants((current) => {
      const next = { ...current }
      products.filter((product) => product.images?.some((url) => url.includes('/catalogue/'))).forEach((product) => {
        if (!next[product.id]) next[product.id] = product.product_variants?.length
          ? product.product_variants.map((variant) => ({
              size: variant.size,
              sku: variant.sku || '',
              stock: String(variant.stock_quantity),
            }))
          : [blankVariant()]
      })
      return next
    })
  }, [products])

  const resetForm = () => {
    setEditing(null); setName(''); setSlug(''); setDescription(''); setPrice('')
    setCurrency('USD'); setImages([]); setVariants([blankVariant()]); setActive(false); setCollectionId('')
  }

  const editProduct = (product: Product) => {
    setEditing(product); setName(product.name); setSlug(product.slug)
    setDescription(product.description || ''); setPrice((product.price_cents / 100).toFixed(2))
    setCurrency(product.currency); setImages(product.images || []); setActive(product.is_active); setCollectionId(product.collection_id || '')
    setVariants(product.product_variants?.map((variant) => ({
      size: variant.size, sku: variant.sku || '', stock: String(variant.stock_quantity),
    })) || [blankVariant()])
    setMessage(''); setError('')
    document.getElementById('admin-product-form')?.scrollIntoView({ behavior: 'smooth' })
  }

  const uploadImages = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true); setError(''); setMessage('')
    try {
      for (const file of Array.from(files)) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) throw new Error('Use JPG, PNG, WebP or AVIF images.')
        if (file.size > 5 * 1024 * 1024) throw new Error('Each image must be smaller than 5 MB.')
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
          reader.onerror = () => reject(new Error('Could not read the selected image.'))
          reader.readAsDataURL(file)
        })
        const result = await request('/admin/product-images', {
          method: 'POST', body: JSON.stringify({ filename: file.name, content_type: file.type, content_base64: base64 }),
        }) as { data: { url: string } }
        setImages((current) => [...current, result.data.url])
      }
      setMessage('Image upload complete.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Image upload failed.') }
    finally { setBusy(false) }
  }

  const toggleImageLibrary = async () => {
    if (showImageLibrary) { setShowImageLibrary(false); return }
    setShowImageLibrary(true)
    if (libraryImages.length) return
    setLibraryLoading(true); setError('')
    try {
      const result = await request('/admin/product-images') as { data: LibraryImage[] }
      setLibraryImages(result.data || [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load the image library.')
    } finally { setLibraryLoading(false) }
  }

  const addLibraryImage = (image: LibraryImage) => {
    setImages((current) => current.includes(image.url) ? current : [...current, image.url])
    setMessage('Image added to this product. Save the product to keep the change.')
  }

  const saveProduct = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    try {
      const payload = {
        name: name.trim(), slug: slug.trim(), description: description.trim() || null,
        price_cents: Math.round(Number(price) * 100), currency, images, is_active: active, collection_id: collectionId || null,
        variants: variants.filter((variant) => variant.size.trim()).map((variant) => ({
          size: variant.size.trim(), sku: variant.sku.trim() || null,
          stock_quantity: Number(variant.stock), is_active: true,
        })),
      }
      if (!payload.name || !payload.slug || !price || !Number.isFinite(payload.price_cents) || payload.price_cents < 0) {
        throw new Error('Enter a product name, URL slug and valid price.')
      }
      if (payload.variants.some((variant) => !Number.isInteger(variant.stock_quantity) || variant.stock_quantity < 0)) {
        throw new Error('Stock quantities must be whole numbers of zero or more.')
      }
      await request(editing ? `/admin/products/${editing.id}` : '/admin/products', {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload),
      })
      await loadProducts(); resetForm(); setMessage(editing ? 'Product updated.' : 'Product created.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save product.') }
    finally { setBusy(false) }
  }

  const updateCatalogueEdit = (id: string, field: keyof CatalogueEdit, value: string) => {
    setCatalogueEdits((current) => ({ ...current, [id]: { ...current[id], [field]: value } }))
  }

  const saveCatalogueDraft = async (product: Product) => {
    const draft = catalogueEdits[product.id]
    if (!draft) return
    const priceCents = Math.round(Number(draft.price) * 100)
    if (!draft.name.trim() || !draft.slug.trim() || !draft.price || !Number.isSafeInteger(priceCents) || priceCents <= 0) {
      setError('Enter a confirmed product name, URL slug and price greater than zero.')
      return
    }
    setSavingDraftId(product.id); setError(''); setMessage('')
    const sizeRows = (catalogueVariants[product.id] || [])
      .filter((variant) => variant.size.trim())
      .map((variant) => ({
        size: variant.size.trim(),
        sku: variant.sku.trim() || null,
        stock_quantity: Number(variant.stock),
        is_active: true,
      }))
    if (sizeRows.some((variant) => !Number.isSafeInteger(variant.stock_quantity) || variant.stock_quantity < 0)) {
      setError('Stock quantities must be whole numbers of zero or more.')
      return
    }
    if (new Set(sizeRows.map((variant) => variant.size.toLowerCase())).size !== sizeRows.length) {
      setError('Each size must be unique for a garment.')
      return
    }
    try {
      await request('/admin/products/' + product.id, {
        method: 'PATCH',
        body: JSON.stringify({
          name: draft.name.trim(), slug: draft.slug.trim(), description: draft.description.trim() || null,
          price_cents: priceCents, currency: draft.currency, collection_id: draft.collection_id || null,
          is_active: false,
          ...(sizeRows.length ? { variants: sizeRows } : {}),
        }),
      })
      await loadProducts()
      setMessage('Saved catalogue details for ' + draft.name.trim() + '. The product remains unpublished.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save catalogue details.')
    } finally { setSavingDraftId(null) }
  }
  const archiveProduct = async (product: Product) => {
    if (!window.confirm(`Archive “${product.name}”? It will no longer appear in the storefront.`)) return
    setBusy(true); setError(''); setMessage('')
    try { await request(`/admin/products/${product.id}`, { method: 'DELETE' }); await loadProducts(); setMessage('Product archived.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not archive product.') }
    finally { setBusy(false) }
  }

  const signIn = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('')
    if (!supabase) { setError('Admin sign-in is not configured. Add the public Supabase URL and anon key to the Vercel environment.'); setBusy(false); return }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) setError(signInError.message)
    setBusy(false)
  }

  const signOut = async () => { await supabase?.auth.signOut(); setProducts([]); resetForm() }

  if (!supabase) return <main className="admin-shell"><section className="admin-login"><a className="admin-back" href="/"> <ArrowLeft size={15}/> Storefront</a><h1>ROAR <em>COUTURE</em></h1><p>Administrator sign-in needs the public Supabase URL and anon key configured for this deployment.</p><p className="admin-hint">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel, then redeploy.</p></section></main>

  if (!session) return <main className="admin-shell"><form className="admin-login" onSubmit={signIn}>
    <a className="admin-back" href="/"><ArrowLeft size={15}/> Storefront</a>
    <div className="admin-lock"><ShieldCheck size={23}/></div><p className="admin-eyebrow">ROAR COUTURE · PRIVATE ACCESS</p>
    <h1>Admin <em>studio.</em></h1><p>Sign in to manage the collection, imagery and inventory.</p>
    <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required /></label>
    <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>
    {error && <p className="admin-error">{error}</p>}
    <button className="admin-primary" disabled={busy}>{busy ? 'SIGNING IN…' : 'SIGN IN'} <ArrowLeft className="admin-arrow-flip" size={15}/></button>
  </form></main>

  const catalogueDrafts = products.filter((product) => product.images?.some((url) => url.includes('/catalogue/')))

  return <main className="admin-shell">
    <header className="admin-topbar"><a className="admin-wordmark" href="/">ROAR <em>COUTURE</em></a><div><span>CATALOGUE MANAGEMENT</span><a className="admin-orders-link" href="/admin/orders">ORDERS</a><button onClick={signOut}><LogOut size={15}/> SIGN OUT</button></div></header>
    <div className="admin-content">
      <div className="admin-heading"><div><p className="admin-eyebrow">THE BACK OFFICE</p><h1>Product <em>studio.</em></h1><p>Manage your collection, imagery, pricing and stock.</p></div><span className="admin-count">{products.length} PRODUCTS</span></div>
      {(error || message) && <p className={error ? 'admin-error admin-notice' : 'admin-success'}>{error || message}</p>}
      <section className="admin-panel" id="admin-product-form">
        <div className="admin-panel-heading"><div><p className="admin-eyebrow">{editing ? 'EDIT COLLECTION ITEM' : 'NEW COLLECTION ITEM'}</p><h2>{editing ? 'Refine the piece.' : 'Add a new piece.'}</h2></div>{editing && <button className="admin-quiet" onClick={resetForm}><X size={15}/> CANCEL EDIT</button>}</div>
        <form onSubmit={saveProduct}>
          <div className="admin-fields">
            <label>Product name<input value={name} onChange={(event) => { setName(event.target.value); if (!editing) setSlug(event.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) }} placeholder="e.g. Signature tailored set" required /></label>
            <label>URL slug<input value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="signature-tailored-set" required /></label>
            <label>Price<input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="0.00" required /></label>
            <label>Collection<select value={collectionId} onChange={(event) => setCollectionId(event.target.value)}><option value="">Unassigned collection</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}</select></label>
            <label>Currency<select value={currency} onChange={(event) => setCurrency(event.target.value as 'USD' | 'ZAR')}><option value="USD">USD · US Dollar</option><option value="ZAR">ZAR · South African Rand</option></select></label>
          </div>
          <label className="admin-wide-label">Description<textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the fabric, fit and details…" /></label>
          <div className="admin-subheading"><h3>Product imagery</h3><div className="admin-image-actions"><button type="button" className="admin-quiet" onClick={toggleImageLibrary}><Images size={15}/>{showImageLibrary ? 'HIDE IMAGE LIBRARY' : 'BROWSE IMAGE LIBRARY'}</button><label className="admin-upload"><ImagePlus size={16}/> UPLOAD NEW<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple onChange={(event) => uploadImages(event.target.files)} /></label></div></div>
          {showImageLibrary && <div className="admin-library">
            <p className="admin-muted">Choose an image already stored in the ROAR COUTURE library. Selected images are attached when you save this product.</p>
            {libraryLoading ? <p className="admin-muted">Loading image library…</p> : libraryImages.length ? <div className="admin-library-grid">{libraryImages.map((image) => {
              const selected = images.includes(image.url)
              return <button type="button" className={selected ? 'admin-library-image is-selected' : 'admin-library-image'} key={image.path} onClick={() => addLibraryImage(image)} aria-pressed={selected} title={selected ? 'Already attached' : 'Add image to product'}>
                <img src={image.url} alt={image.name}/><span>{selected ? 'ADDED' : 'ADD IMAGE'}</span><small>{image.name}</small>
              </button>
            })}</div> : <p className="admin-muted">No existing images found in the catalogue folder.</p>}
          </div>}
          {images.length > 0 ? <div className="admin-image-list">{images.map((url, index) => <div key={url}><img src={url} alt={`Product image ${index + 1}`}/><button type="button" onClick={() => setImages((current) => current.filter((item) => item !== url))} aria-label="Remove image"><X size={14}/></button></div>)}</div> : <p className="admin-muted">No product images attached yet.</p>}
          <div className="admin-subheading"><h3>Sizes & inventory</h3><button type="button" className="admin-quiet" onClick={() => setVariants((current) => [...current, blankVariant()])}><Plus size={15}/> ADD SIZE</button></div>
          <div className="admin-variant-head"><span>SIZE</span><span>SKU (OPTIONAL)</span><span>STOCK QTY</span><span /></div>
          {variants.map((variant, index) => <div className="admin-variant-row" key={index}>
            <input aria-label="Size" value={variant.size} onChange={(event) => setVariants((current) => current.map((item, i) => i === index ? {...item, size: event.target.value} : item))} placeholder="S, M, L, 8, 10…" />
            <input aria-label="SKU" value={variant.sku} onChange={(event) => setVariants((current) => current.map((item, i) => i === index ? {...item, sku: event.target.value} : item))} placeholder="Optional SKU" />
            <input aria-label="Stock quantity" type="number" min="0" step="1" value={variant.stock} onChange={(event) => setVariants((current) => current.map((item, i) => i === index ? {...item, stock: event.target.value} : item))} />
            <button type="button" className="admin-remove" onClick={() => setVariants((current) => current.filter((_, i) => i !== index))} aria-label="Remove size"><Trash2 size={15}/></button>
          </div>)}
          <label className="admin-active"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)}/> Publish this product on the storefront</label>
          <div className="admin-form-actions"><button type="submit" className="admin-primary" disabled={busy}><Save size={16}/>{busy ? 'SAVING…' : editing ? 'SAVE CHANGES' : 'CREATE PRODUCT'}</button><button type="button" className="admin-quiet" onClick={resetForm}>CLEAR FORM</button></div>
        </form>
      </section>
      {catalogueDrafts.length > 0 && <section className="admin-panel admin-visual-catalogue">
        <div className="admin-panel-heading">
          <div><p className="admin-eyebrow">PRIVATE IMAGE REVIEW</p><h2>See every <em>piece.</em></h2><p className="admin-muted">A private preview of the uploaded catalogue. These images are not published to the shop.</p></div>
          <span className="admin-count">{catalogueDrafts.length} PHOTOGRAPHS</span>
        </div>
        <div className="admin-visual-grid">
          {catalogueDrafts.map((product, index) => {
            const imageUrl = product.images?.[0]
            const imageName = imageUrl?.split('/').pop() || 'Product photograph'
            const imageStatus = imageUrl ? imageChecks[imageUrl] : 'failed'
            return <article className="admin-visual-card" key={product.id}>
              <a className="admin-visual-photo" href={imageUrl || undefined} target="_blank" rel="noreferrer" aria-label={`Open original photograph ${imageName}`}>
                {imageUrl ? <img src={imageUrl} alt={imageName} loading={index < 4 ? 'eager' : 'lazy'}
                  onLoad={() => setImageChecks((current) => ({ ...current, [imageUrl]: 'loaded' }))}
                  onError={() => setImageChecks((current) => ({ ...current, [imageUrl]: 'failed' }))} /> : <span className="admin-visual-failed">NO IMAGE URL</span>}
                {imageStatus === 'failed' && <span className="admin-visual-failed">IMAGE NOT LOADING</span>}
              </a>
              <div className="admin-visual-meta">
                <span className="admin-visual-number">LOOK {String(index + 1).padStart(2, '0')}</span>
                <strong>{imageName}</strong>
                <span className={imageStatus === 'loaded' ? 'admin-visual-status is-loaded' : imageStatus === 'failed' ? 'admin-visual-status is-failed' : 'admin-visual-status'}>
                  {imageStatus === 'loaded' ? 'IMAGE LOADED' : imageStatus === 'failed' ? 'CHECK IMAGE URL' : 'LOADING IMAGE…'}
                </span>
                <small>{product.collections?.name || 'Unassigned'} · ${(product.price_cents / 100).toFixed(2)} {product.currency}</small>
              </div>
            </article>
          })}
        </div>
      </section>}
      {catalogueDrafts.length > 0 && <section className="admin-panel admin-catalogue-workbench">
        <div className="admin-panel-heading"><div><p className="admin-eyebrow">CATALOGUE COMPLETION</p><h2>Prepare your <em>pieces.</em></h2><p className="admin-muted">Complete confirmed product details below. Saving never publishes a product.</p></div><span className="admin-count">{catalogueDrafts.length} ITEMS</span></div>
        <div className="admin-catalogue-list">
          {catalogueDrafts.map((product) => {
            const draft = catalogueEdits[product.id]
            if (!draft) return null
            return <article className="admin-catalogue-card" key={product.id}>
              {product.images?.[0] ? <img className="admin-catalogue-photo" src={product.images[0]} alt={product.name} /> : <div className="admin-product-placeholder"><ImagePlus size={20}/></div>}
              <div className="admin-catalogue-fields"><div className="admin-catalogue-grid">
                <label>Garment name<input value={draft.name} placeholder="Enter confirmed garment name" onChange={(event) => { const value = event.target.value; updateCatalogueEdit(product.id, "name", value); updateCatalogueEdit(product.id, "slug", value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")) }} /></label>
                <label>Price<input type="number" min="0.01" step="0.01" value={draft.price} placeholder="0.00" onChange={(event) => updateCatalogueEdit(product.id, "price", event.target.value)} /></label>
                <label>Currency<select value={draft.currency} onChange={(event) => updateCatalogueEdit(product.id, "currency", event.target.value as "USD" | "ZAR")}><option value="USD">USD</option><option value="ZAR">ZAR</option></select></label>
                <label>Collection<select value={draft.collection_id} onChange={(event) => updateCatalogueEdit(product.id, "collection_id", event.target.value)}><option value="">Unassigned</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}</select></label>
                <label className="admin-catalogue-description">Description<textarea rows={2} value={draft.description} placeholder="Add confirmed fabric, fit and design details…" onChange={(event) => updateCatalogueEdit(product.id, "description", event.target.value)} /></label>
              </div>
              <div className="admin-catalogue-inventory">
                <div className="admin-catalogue-inventory-heading"><strong>Sizes & stock</strong><button type="button" className="admin-quiet" onClick={() => setCatalogueVariants((current) => ({ ...current, [product.id]: [...(current[product.id] || [blankVariant()]), blankVariant()] }))}><Plus size={13}/> ADD SIZE</button></div>
                {(catalogueVariants[product.id] || [blankVariant()]).map((variant, index) => <div className="admin-catalogue-size-row" key={index}>
                  <input aria-label={`Size ${index + 1} for ${product.name}`} value={variant.size} placeholder="Size (e.g. S, M, 10)" onChange={(event) => setCatalogueVariants((current) => ({ ...current, [product.id]: (current[product.id] || [blankVariant()]).map((item, i) => i === index ? { ...item, size: event.target.value } : item) }))} />
                  <input aria-label={`SKU ${index + 1} for ${product.name}`} value={variant.sku} placeholder="SKU (optional)" onChange={(event) => setCatalogueVariants((current) => ({ ...current, [product.id]: (current[product.id] || [blankVariant()]).map((item, i) => i === index ? { ...item, sku: event.target.value } : item) }))} />
                  <input aria-label={`Stock quantity for size ${index + 1} of ${product.name}`} type="number" min="0" step="1" value={variant.stock} onChange={(event) => setCatalogueVariants((current) => ({ ...current, [product.id]: (current[product.id] || [blankVariant()]).map((item, i) => i === index ? { ...item, stock: event.target.value } : item) }))} />
                  <button type="button" className="admin-remove" aria-label={`Remove size ${index + 1}`} onClick={() => setCatalogueVariants((current) => ({ ...current, [product.id]: (current[product.id] || []).filter((_, i) => i !== index) }))}><Trash2 size={14}/></button>
                </div>)}
              </div>
              <div className="admin-catalogue-footer"><span className="admin-status">UNPUBLISHED · {(catalogueVariants[product.id] || []).filter((variant) => variant.size.trim()).length} SIZES ENTERED</span><button type="button" className="admin-primary" disabled={busy || savingDraftId !== null || !draft.name.trim() || !draft.price || Number(draft.price) <= 0} onClick={() => saveCatalogueDraft(product)}><Save size={14}/>{savingDraftId === product.id ? "SAVING…" : "SAVE DETAILS"}</button><button type="button" className="admin-quiet" onClick={() => editProduct(product)}><Pencil size={14}/> FULL EDITOR</button></div></div>
            </article>
          })}
        </div>
      </section>}
      <section className="admin-products"><div className="admin-panel-heading"><div><p className="admin-eyebrow">YOUR COLLECTION</p><h2>All products</h2></div><span className="admin-muted">{products.filter((product) => product.is_active).length} published</span></div>
        {products.length === 0 ? <div className="admin-empty"><PackagePlus size={28}/><h3>Your catalogue starts here.</h3><p>Add your first product using the form above.</p></div> : <div className="admin-product-list">{products.map((product) => <article className="admin-product-row" key={product.id}>
          {product.images[0] ? <img src={product.images[0]} alt="" /> : <div className="admin-product-placeholder"><ImagePlus size={20}/></div>}
          <div className="admin-product-detail"><h3>{product.name}</h3><p>{product.collections?.name || 'Unassigned'} · {product.slug} · {product.currency} {(product.price_cents / 100).toFixed(2)}</p><span>{product.product_variants?.length || 0} sizes · {product.product_variants?.reduce((sum, variant) => sum + Math.max(variant.stock_quantity - (variant.reserved_quantity || 0), 0), 0) || 0} available · {product.product_variants?.reduce((sum, variant) => sum + (variant.reserved_quantity || 0), 0) || 0} reserved</span></div>
          <span className={product.is_active ? 'admin-status is-live' : 'admin-status'}>{product.is_active ? 'PUBLISHED' : 'DRAFT / ARCHIVED'}</span>
          <div className="admin-product-actions"><button onClick={() => editProduct(product)} aria-label={`Edit ${product.name}`}><Pencil size={16}/></button>{product.is_active && <button onClick={() => archiveProduct(product)} aria-label={`Archive ${product.name}`}><Trash2 size={16}/></button>}</div>
        </article>)}</div>}
      </section>
    </div>
  </main>
}

export default Admin
