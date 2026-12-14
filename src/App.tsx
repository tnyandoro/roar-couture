import Admin from './Admin'
import AdminOrders from './AdminOrders'
import './collection-categories.css'
import './auth.css'
import { useEffect, useMemo, useState } from 'react'
import { type Provider, type Session } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { ArrowDown, ArrowRight, Instagram, Facebook, Menu, X, ShoppingBag, Plus, Minus, Trash2, Sparkles, Ruler, Heart, MessageCircle } from 'lucide-react'
import roarLogo from './assets/logo.jpeg'
import redBlueSet from './assets/Rednblue_set.jpeg'
import africanDesign from './assets/africandesign.jpeg'

const instagramUrl = 'https://www.instagram.com/roar.couture.official/'
const apiBase = import.meta.env.VITE_API_BASE_URL || '/api'
const CART_STORAGE_KEY = 'roar-couture-cart'

type ProductVariant = {
  id: string
  size: string
  sku: string | null
  stock_quantity: number
  reserved_quantity: number
  is_active: boolean
}
type Collection = { id: string; slug: string; name: string; description: string | null; image_url: string | null; sort_order: number }
type Product = {
  id: string
  slug: string
  name: string
  description: string | null
  price_cents: number
  currency: 'USD' | 'ZAR'
  images: string[]
  is_active: boolean
  collection_id: string | null
  collections?: { id: string; slug: string; name: string } | null
  product_variants: ProductVariant[]
}
type CartItem = { productId: string; variantId: string; quantity: number }

function availableStock(variant: ProductVariant) {
  return Math.max(0, variant.stock_quantity - variant.reserved_quantity)
}

function displayProductName(product: Product) {
  const draftNumber = product.slug.match(/^catalogue-draft-(\\d+)/i)?.[1]
  return draftNumber ? `Look ${draftNumber}` : product.name
}

function formatPrice(priceCents: number, currency: Product['currency']) {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(priceCents / 100)
}

function Storefront() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [products, setProducts] = useState<Product[]>([])
  const [collections, setCollections] = useState<Collection[]>([])
  const [selectedCollection, setSelectedCollection] = useState('all')
  const [selectedSizes, setSelectedSizes] = useState<Record<string, string>>({})
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]')
      return Array.isArray(saved) ? saved.filter((item): item is CartItem =>
        typeof item?.productId === 'string' && typeof item?.variantId === 'string'
        && Number.isInteger(item?.quantity) && item.quantity > 0) : []
    } catch { return [] }
  })
  const [loading, setLoading] = useState(true)
  const [catalogueError, setCatalogueError] = useState('')
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authBusy, setAuthBusy] = useState<Provider | null>(null)
  const [authError, setAuthError] = useState('')
  const closeMenu = () => setMenuOpen(false)
  const selectCollection = (slug: string) => {
    setSelectedCollection(slug)
    window.requestAnimationFrame(() => {
      document.getElementById('collection-products')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      })
    })
  }
  const cartCount = cartItems.reduce((total, item) => total + item.quantity, 0)

  const loadProducts = async () => {
    setLoading(true)
    setCatalogueError('')
    try {
      const [response, collectionResponse] = await Promise.all([
        fetch(`${apiBase}/catalogue`, { headers: { Accept: 'application/json' } }),
        fetch(`${apiBase}/collections`, { headers: { Accept: 'application/json' } }),
      ])
      const body = await response.json().catch(() => ({})) as { data?: Product[]; error?: string }
      const collectionBody = await collectionResponse.json().catch(() => ({})) as { data?: Collection[]; error?: string }
      // Keep collection navigation available even if the product endpoint fails.
      if (collectionResponse.ok) {
        setCollections(Array.isArray(collectionBody.data) ? collectionBody.data : [])
      } else {
        setCollections([])
      }
      if (!response.ok) throw new Error(body.error || 'The product catalogue could not be loaded.')
      if (!collectionResponse.ok) throw new Error(collectionBody.error || 'Collections could not be loaded.')
      const catalogue = Array.isArray(body.data) ? body.data : []
      setProducts(catalogue)
      // Reconcile the saved bag against live catalogue availability on every load.
      setCartItems((current) => current.flatMap((item) => {
        const product = catalogue.find((entry) => entry.id === item.productId)
        const variant = product?.product_variants?.find((entry) => entry.id === item.variantId)
        if (!product?.is_active || !variant?.is_active || availableStock(variant) <= 0) return []
        return [{ ...item, quantity: Math.min(item.quantity, availableStock(variant)) }]
      }))
      setSelectedSizes((current) => {
        const next = { ...current }
        catalogue.forEach((product) => {
          const available = product.product_variants?.filter((variant) => variant.is_active && availableStock(variant) > 0) || []
          if (!available.some((variant) => variant.id === next[product.id])) {
            next[product.id] = available[0]?.id || ''
          }
        })
        return next
      })
    } catch (reason) {
      setCatalogueError(reason instanceof Error ? reason.message : 'The collection could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadProducts() }, [])

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      return
    }

    let active = true
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      setSession(data.session)
      setAuthLoading(false)
      if (error) setAuthError('We could not restore your sign-in. Please try again.')
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setAuthLoading(false)
      setAuthError('')
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('checkout') !== '1') return
    setCartOpen(true)
    url.searchParams.delete('checkout')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  const signInWithProvider = async (provider: Provider) => {
    if (!supabase) {
      setAuthError('Account sign-in is not configured yet. Please contact the boutique.')
      return
    }

    setAuthBusy(provider)
    setAuthError('')
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/?checkout=1`,
        ...(provider === 'google' ? { queryParams: { prompt: 'select_account' } } : {}),
      },
    })

    if (error) {
      setAuthError(error.message || 'Unable to start sign-in. Please try again.')
      setAuthBusy(null)
    }
  }

  const signOut = async () => {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) setAuthError('We could not sign you out. Please try again.')
    else setAuthError('')
  }
  useEffect(() => {
    try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems)) } catch { /* Storage may be unavailable. */ }
  }, [cartItems])

  const productsById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products])
  const visibleProducts = selectedCollection === 'all' ? products : products.filter((product) => product.collections?.slug === selectedCollection)
  const cartLines = cartItems.flatMap((item) => {
    const product = productsById.get(item.productId)
    const variant = product?.product_variants?.find((entry) => entry.id === item.variantId)
    return product && variant ? [{ ...item, product, variant }] : []
  })

  const addToBag = (product: Product) => {
    const variantId = selectedSizes[product.id]
    const variant = product.product_variants?.find((entry) => entry.id === variantId && entry.is_active)
    if (!variant || availableStock(variant) <= 0) return
    setCartItems((items) => {
      const existing = items.find((item) => item.productId === product.id && item.variantId === variantId)
      const currentQuantity = existing?.quantity || 0
      if (currentQuantity >= availableStock(variant)) return items
      return existing
        ? items.map((item) => item.productId === product.id && item.variantId === variantId
          ? { ...item, quantity: Math.min(item.quantity + 1, availableStock(variant)) } : item)
        : [...items, { productId: product.id, variantId, quantity: 1 }]
    })
    setCartOpen(true)
  }

  const changeQuantity = (productId: string, variantId: string, amount: number) => {
    const product = productsById.get(productId)
    const variant = product?.product_variants?.find((entry) => entry.id === variantId && entry.is_active)
    if (!variant) {
      removeFromBag(productId, variantId)
      return
    }
    setCartItems((items) => items
      .map((item) => item.productId === productId && item.variantId === variantId
        ? { ...item, quantity: Math.min(availableStock(variant), Math.max(0, item.quantity + amount)) } : item)
      .filter((item) => item.quantity > 0))
  }

  const removeFromBag = (productId: string, variantId: string) => {
    setCartItems((items) => items.filter((item) => item.productId !== productId || item.variantId !== variantId))
  }

  const totals = cartLines.reduce<Record<string, number>>((result, item) => {
    result[item.product.currency] = (result[item.product.currency] || 0)
      + item.product.price_cents * item.quantity
    return result
  }, {})

  const equatorStories = [
    { title: 'The Art of Arrival', place: 'A moment in the city', description: 'A confident silhouette for evenings that deserve a little more presence.', image: redBlueSet, tone: 'equator-wine' },
    { title: 'Caribbean Rhum', place: 'The warmth of the occasion', description: 'Rich colour, expressive details and pieces that bring a room to life.', image: africanDesign, tone: 'equator-rust' },
    { title: 'Wild Vanilla', place: 'Quietly unforgettable', description: 'An effortless point of view, made for the moments in between.', image: products[0]?.images?.[0] || redBlueSet, tone: 'equator-forest' },
  ]
  const [activeEquatorStory, setActiveEquatorStory] = useState(1)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveEquatorStory((current) => (current + 1) % equatorStories.length)
    }, 6500)
    return () => window.clearInterval(timer)
  }, [products.length])

  return (
    <main>
      <div className="announcement">THE ROAR COUTURE EDIT · A MORE CONSIDERED WAY TO DRESS <a href={instagramUrl} target="_blank" rel="noreferrer">FOLLOW THE JOURNEY <ArrowRight size={12} /></a></div>

      <header className="site-header">
        <div className="header-main">
          <button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}>{menuOpen ? <X /> : <Menu />}</button>
          <div className="header-socials header-socials-desktop" aria-label="Social media">
            <a className="header-social" href={instagramUrl} target="_blank" rel="noopener noreferrer" aria-label="Visit ROAR COUTURE on Instagram"><Instagram size={19} strokeWidth={1.8} /></a>
              <a className="header-social" href="https://www.tiktok.com/@roar_couture" target="_blank" rel="noopener noreferrer" aria-label="Visit ROAR COUTURE on TikTok"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.55v13.67a2.89 2.89 0 0 1-2.89 2.89 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.3 0 .59.05.87.14V9.3a6.45 6.45 0 0 0-.87-.06 6.44 6.44 0 0 0-6.44 6.44 6.44 6.44 0 0 0 6.44 6.44 6.44 6.44 0 0 0 6.44-6.44V8.7a8.31 8.31 0 0 0 4.87 1.57V6.72c-.37 0-.74-.01-1.1-.03z" /></svg></a>
              <span className="header-social header-social-placeholder" aria-label="Facebook unavailable until profile link is provided"><Facebook size={19} strokeWidth={1.8} /><span className="social-unavailable-label">Unavailable</span></span>
          </div>
          <a className="brand-logo" href="#home" aria-label="ROAR COUTURE home"><img src={roarLogo} alt="ROAR COUTURE" /></a>
          <div className="header-actions">
            <button className="bag-button" onClick={() => setCartOpen(true)} aria-label={`Open shopping bag, ${cartCount} items`}>
              <ShoppingBag size={19} /><span className="bag-label">BAG</span><span className="bag-count">{cartCount}</span>
            </button>
          </div>
        </div>
        <nav className={menuOpen ? 'nav nav-open' : 'nav'} aria-label="Main navigation">
          <a href="#collection" onClick={closeMenu}>Shop the edit</a>
          <a href="#story" onClick={closeMenu}>Our point of view</a>
          <a href="#contact" onClick={closeMenu}>Connect</a>
          <div className="nav-socials" aria-label="Follow ROAR COUTURE">
            <a className="header-social" href={instagramUrl} target="_blank" rel="noopener noreferrer" aria-label="Visit ROAR COUTURE on Instagram"><Instagram size={19} strokeWidth={1.8} /></a>
              <a className="header-social" href="https://www.tiktok.com/@roar_couture" target="_blank" rel="noopener noreferrer" aria-label="Visit ROAR COUTURE on TikTok"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.55v13.67a2.89 2.89 0 0 1-2.89 2.89 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.3 0 .59.05.87.14V9.3a6.45 6.45 0 0 0-.87-.06 6.44 6.44 0 0 0-6.44 6.44 6.44 6.44 0 0 0 6.44 6.44 6.44 6.44 0 0 0 6.44-6.44V8.7a8.31 8.31 0 0 0 4.87 1.57V6.72c-.37 0-.74-.01-1.1-.03z" /></svg></a>
              <span className="header-social header-social-placeholder" aria-label="Facebook unavailable until profile link is provided"><Facebook size={19} strokeWidth={1.8} /><span className="social-unavailable-label">Unavailable</span></span>
          </div>
        </nav>
      </header>

      <section className="hero" id="home">
        <div className="hero-image" role="img" aria-label="ROAR COUTURE collection look" style={{ backgroundImage: `url(${redBlueSet})` }} />
        <div className="hero-shade" />
        <div className="hero-copy">
          <p className="eyebrow light">THE ROAR COUTURE POINT OF VIEW</p>
          <h1>Dress with<br /><em>intention.</em></h1>
          <p className="hero-description">A considered edit of fashion for the way<br />you want to move through the world.</p>
          <a className="hero-link" href="#collection">EXPLORE THE COLLECTION <ArrowRight size={16} /></a>
        </div>
        <div className="hero-index"><span>ROAR</span><span className="index-line" /><span>01</span></div>
        <a className="scroll-cue" href="#story"><span>SCROLL TO DISCOVER</span><ArrowDown size={14} /></a>
      </section>

      <section className="intro section-wrap" id="story">
        <div className="intro-label"><span className="eyebrow">A BOUTIQUE WITH A POINT OF VIEW</span><span className="small-rule" /></div>
        <div className="intro-copy">
          <h2>Less, but<br /><em>better chosen.</em></h2>
          <p>ROAR COUTURE is a premium fashion boutique built around a simple belief: what you wear should feel like you. We curate our own collection with an eye for distinctive style, thoughtful details and pieces that earn their place in your wardrobe.</p>
          <a className="text-link" href="#collection">DISCOVER THE ROAR EDIT <ArrowRight size={15} /></a>
        </div>
      </section>

      <section className="editorial-feature" aria-labelledby="editorial-title">
        <div className="editorial-image">
          <img src={africanDesign} alt="A look from the ROAR COUTURE visual collection" loading="lazy" />
        </div>
        <div className="editorial-copy">
          <p className="eyebrow">THE ART OF PERSONAL STYLE</p>
          <h2 id="editorial-title">Your wardrobe.<br /><em>Your signature.</em></h2>
          <p>Not more clothes. More considered choices. Discover pieces selected to bring character, confidence and a little more intention to the everyday.</p>
          <a className="text-link" href="#collection">MEET THE COLLECTION <ArrowRight size={15} /></a>
        </div>
      </section>

      <section className="equator-section" aria-labelledby="equator-title">
        <div className="equator-heading">
          <p className="eyebrow">THE ROAR COUTURE STORIES</p>
          <h2 id="equator-title">Three places beyond<br /><em>the equator.</em></h2>
        </div>
        <div className="equator-accordion" role="tablist" aria-label="Explore three style stories">
          {equatorStories.map((story, index) => {
            const isActive = activeEquatorStory === index
            return (
              <button
                type="button"
                key={story.title}
                className={isActive ? `equator-panel is-active ${story.tone}` : `equator-panel ${story.tone}`}
                onClick={() => setActiveEquatorStory(index)}
                role="tab"
                aria-selected={isActive}
                aria-controls={`equator-story-${index}`}
                id={`equator-tab-${index}`}
              >
                <span className="equator-panel-number">{String(index + 1).padStart(2, '0')} / 03</span>
                <span className="equator-panel-image" style={{ backgroundImage: `linear-gradient(rgba(15,18,15,.14), rgba(15,18,15,.36)), url("${story.image}")` }} />
                {isActive ? (
                  <span className="equator-panel-copy" id={`equator-story-${index}`}>
                    <span className="eyebrow">{story.place}</span>
                    <span className="equator-panel-title">{story.title}</span>
                    <span className="equator-panel-description">{story.description}</span>
                    <span className="equator-panel-link">DISCOVER THE EDIT <ArrowRight size={14} /></span>
                  </span>
                ) : (
                  <span className="equator-panel-closed-title">{story.title}</span>
                )}
                <span className="equator-panel-index">{String(index + 1).padStart(2, '0')}</span>
              </button>
            )
          })}
        </div>
        <div className="equator-progress" aria-label={`Story ${activeEquatorStory + 1} of 3`}>
          {equatorStories.map((story, index) => <button key={story.title} type="button" aria-label={`Show story ${index + 1}: ${story.title}`} className={index === activeEquatorStory ? 'is-active' : ''} onClick={() => setActiveEquatorStory(index)} />)}
        </div>
      </section>

      <section className="collection" id="collection">
        <div className="collection-heading">
          <div><p className="eyebrow">CURATED BY ROAR COUTURE</p><h2>The collection<br /><em>starts here.</em></h2></div>
          <p className="collection-note">A focused edit of pieces chosen for their character,<br />versatility and unmistakable point of view.</p>
        </div>
        {!loading && collections.length > 0 && (
          <div className="collection-category-grid" aria-label="Explore ROAR COUTURE collections">
            {collections.map((collection, index) => (
              <button
                type="button"
                key={collection.id}
                className={selectedCollection === collection.slug ? 'collection-category-card is-selected' : 'collection-category-card'}
                onClick={() => selectCollection(collection.slug)}
                aria-pressed={selectedCollection === collection.slug}
              >
                <span className="collection-category-index">0{index + 1} <span>/ 05</span></span>
                <span className="collection-category-name">{collection.name}</span>
                <span className="collection-category-action">EXPLORE COLLECTION <ArrowRight size={14} /></span>
              </button>
            ))}
          </div>
        )}
        {!loading && collections.length > 0 && <div className="collection-filter" role="group" aria-label="Browse collections">
          <button className={selectedCollection === 'all' ? 'collection-filter-button is-selected' : 'collection-filter-button'} onClick={() => setSelectedCollection('all')}>ALL PIECES</button>
          {collections.map((collection) => <button key={collection.id} className={selectedCollection === collection.slug ? 'collection-filter-button is-selected' : 'collection-filter-button'} onClick={() => setSelectedCollection(collection.slug)}>{collection.name.toUpperCase()}</button>)}
        </div>}
        {loading ? <div className="catalogue-state" role="status">Curating the collection…</div> : catalogueError ? (
          <div className="catalogue-state" role="alert"><p>{catalogueError}</p><button className="catalogue-retry" onClick={() => void loadProducts()}>TRY AGAIN <ArrowRight size={14} /></button></div>
        ) : visibleProducts.length === 0 ? (
          <div className="catalogue-state" id="collection-products"><img src={africanDesign} alt="" /><h3>The collection is taking shape.</h3><p>Our next pieces will appear here as soon as they are published.</p></div>
        ) : (
          <div className="look-grid" id="collection-products">
            {visibleProducts.map((product, index) => {
              const availableVariants = product.product_variants?.filter((variant) => variant.is_active && availableStock(variant) > 0) || []
              const selectedVariant = availableVariants.find((variant) => variant.id === selectedSizes[product.id])
              const image = product.images?.[0] || africanDesign
              return (
                <article className="look-card product-card" key={product.id}>
                  <img src={image} alt={product.name} loading={index < 4 ? 'eager' : 'lazy'} />
                  <div className="product-card-info">
                    <p className="product-brand">ROAR COUTURE <span>· {product.collections?.name || 'THE EDIT'}</span></p>
                    <h3>{displayProductName(product)}</h3>
                    <p className="product-price">{formatPrice(product.price_cents, product.currency)}</p>
                    {product.description && <p className="product-description">{product.description}</p>}
                    {availableVariants.length > 0 ? (
                      <label className="product-size-label">AVAILABLE SIZES
                        <select value={selectedVariant?.id || ''} onChange={(event) => setSelectedSizes((current) => ({ ...current, [product.id]: event.target.value }))} disabled={!product.is_active} aria-label={`Choose size for ${product.name}`}>
                          {availableVariants.map((variant) => <option value={variant.id} key={variant.id}>{variant.size} · {availableStock(variant)} available</option>)}
                        </select>
                      </label>
                    ) : (
                      <p className="product-size-pending">SIZE DETAILS TO BE CONFIRMED</p>
                    )}
                    <button className="add-to-bag product-add" onClick={() => addToBag(product)} disabled={!product.is_active || !selectedVariant}>
                      {selectedVariant && product.is_active ? 'ADD TO BAG' : 'COMING SOON'} <Plus size={13} />
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
        <p className="collection-footnote">A CONSIDERED EDIT · ROAR COUTURE</p>
      </section>

      <section className="closing" id="contact" style={{ backgroundImage: `linear-gradient(rgba(26,24,21,.72), rgba(26,24,21,.8)), url(${africanDesign})` }}>
        <p className="eyebrow light">A DIFFERENT WAY TO GET DRESSED</p>
        <h2>Find your<br /><em>own signature.</em></h2>
        <a className="closing-link" href={instagramUrl} target="_blank" rel="noreferrer"><Instagram size={17} /> FOLLOW ROAR COUTURE</a>
      </section>

      <section className="brand-promises" aria-label="The ROAR COUTURE experience">
        <div className="promise-item"><Sparkles size={22} strokeWidth={1.4} /><div><h3>CURATED WITH INTENTION</h3><p>Distinctive pieces, thoughtfully selected</p></div></div>
        <div className="promise-item"><Ruler size={22} strokeWidth={1.4} /><div><h3>DETAILS THAT MATTER</h3><p>Explore available sizes and product details</p></div></div>
        <div className="promise-item"><Heart size={22} strokeWidth={1.4} /><div><h3>YOUR OWN SIGNATURE</h3><p>A considered edit for individual style</p></div></div>
        <div className="promise-item"><MessageCircle size={22} strokeWidth={1.4} /><div><h3>LET'S CONNECT</h3><p>We're one message away on Instagram</p></div></div>
      </section>

      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <a className="footer-logo" href="#home" aria-label="ROAR COUTURE home"><img src={roarLogo} alt="ROAR COUTURE — A Custom of Elegance" loading="lazy" /></a>
            <p className="footer-kicker">A CUSTOM OF ELEGANCE</p>
            <h3>SUPPORT</h3>
            <p>For product, styling and order enquiries, connect with our team on Instagram.</p>
            <a className="footer-contact" href={instagramUrl} target="_blank" rel="noreferrer">MESSAGE ROAR COUTURE <ArrowRight size={13} /></a>
          </div>
          <div className="footer-column">
            <h3>EXPLORE THE EDIT</h3>
            <a href="#collection">All pieces</a>
            <a href="#collection">New arrivals</a>
            <a href="#collection">Dresses</a>
            <a href="#collection">Two-piece sets</a>
            <a href="#collection">Occasion wear</a>
            <a href="#collection">Accessories</a>
          </div>
          <div className="footer-column">
            <h3>THE BOUTIQUE</h3>
            <a href="#story">Our point of view</a>
            <a href="#editorial-title">The ROAR edit</a>
            <a href="#contact">Get in touch</a>
            <a href="#collection">Shop the collection</a>
          </div>
          <div className="footer-column footer-social-column">
            <h3>FOLLOW US</h3>
            <div className="footer-socials" aria-label="ROAR COUTURE social media">
              <a className="header-social" href={instagramUrl} target="_blank" rel="noopener noreferrer" aria-label="Visit ROAR COUTURE on Instagram"><Instagram size={19} strokeWidth={1.8} /></a>
              <a className="header-social" href="https://www.tiktok.com/@roar_couture" target="_blank" rel="noopener noreferrer" aria-label="Visit ROAR COUTURE on TikTok"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.55v13.67a2.89 2.89 0 0 1-2.89 2.89 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.3 0 .59.05.87.14V9.3a6.45 6.45 0 0 0-.87-.06 6.44 6.44 0 0 0-6.44 6.44 6.44 6.44 0 0 0 6.44 6.44 6.44 6.44 0 0 0 6.44-6.44V8.7a8.31 8.31 0 0 0 4.87 1.57V6.72c-.37 0-.74-.01-1.1-.03z" /></svg></a>
              <span className="header-social header-social-placeholder" aria-label="Facebook unavailable until profile link is provided"><Facebook size={19} strokeWidth={1.8} /><span className="social-unavailable-label">Unavailable</span></span>
            </div>
            <p>Follow along for new pieces, styling inspiration and the latest from ROAR COUTURE.</p>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} ROAR COUTURE. ALL RIGHTS RESERVED.</span>
          <span>AN INDEPENDENT FASHION POINT OF VIEW</span>
          <a href="#home">BACK TO TOP ↑</a>
        </div>
      </footer>

      {cartOpen && <div className="cart-layer">
        <button className="cart-backdrop" aria-label="Close shopping bag" onClick={() => setCartOpen(false)} />
        <aside className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title">
          <div className="cart-header">
            <div><p className="eyebrow">ROAR COUTURE</p><h2 id="cart-title">Your bag <span>({cartCount})</span></h2></div>
            <button className="cart-close" onClick={() => setCartOpen(false)} aria-label="Close shopping bag"><X /></button>
          </div>
          {cartLines.length === 0 ? (
            <div className="cart-empty">
              <ShoppingBag size={32} strokeWidth={1} />
              <h3>Your bag is waiting.</h3>
              <p>Explore the collection and add a piece you love.</p>
              <button className="cart-continue" onClick={() => { setCartOpen(false); document.getElementById('collection')?.scrollIntoView({ behavior: 'smooth' }) }}>EXPLORE COLLECTION <ArrowRight size={14} /></button>
            </div>
          ) : (
            <>
              <div className="cart-items">
                {cartLines.map((item) => (
                  <div className="cart-item" key={item.variantId}>
                    <img src={item.product.images?.[0] || africanDesign} alt={item.product.name} />
                    <div className="cart-item-info">
                      <p className="cart-item-brand">ROAR COUTURE</p>
                      <h3>{item.product.name}</h3>
                      <p className="cart-price-note">Size: {item.variant.size}</p>
                      <p className="cart-price-note">{formatPrice(item.product.price_cents, item.product.currency)}</p>
                      <p className="cart-price-note">{Math.max(0, availableStock(item.variant) - item.quantity)} remaining in stock</p>
                      <div className="quantity-control">
                        <button onClick={() => changeQuantity(item.productId, item.variantId, -1)} aria-label={`Decrease ${item.product.name} quantity`}><Minus size={12} /></button>
                        <span>{item.quantity}</span>
                        <button onClick={() => changeQuantity(item.productId, item.variantId, 1)} aria-label={`Increase ${item.product.name} quantity`} disabled={item.quantity >= availableStock(item.variant)}><Plus size={12} /></button>
                      </div>
                    </div>
                    <button className="remove-item" onClick={() => removeFromBag(item.productId, item.variantId)} aria-label={`Remove ${item.product.name}`}><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
              <div className="cart-summary">
                {Object.entries(totals).map(([currency, amount]) => <p className="cart-total" key={currency}>Subtotal · {currency}: <strong>{formatPrice(amount, currency as Product['currency'])}</strong></p>)}
                <p>Stock is checked again at checkout. Delivery costs are calculated separately.</p>
                <section className="checkout-auth-panel" aria-label="Customer sign-in">
                  {authLoading ? (
                    <p className="checkout-auth-copy" role="status">Checking your account…</p>
                  ) : session ? (
                    <div className="checkout-account">
                      <p className="eyebrow">ACCOUNT CONNECTED</p>
                      <p className="checkout-account-email">Signed in as <strong>{session.user.email || 'your account'}</strong></p>
                      <button className="checkout-signout" type="button" onClick={() => void signOut()}>SIGN OUT</button>
                      <p className="checkout-auth-copy">Your account is ready. Online payment checkout will be available once payment setup is complete.</p>
                    </div>
                  ) : (
                    <>
                      <p className="checkout-auth-title">Sign in to continue</p>
                      <p className="checkout-auth-copy">Use your Google or Facebook account to continue securely. Your bag will be waiting when you return.</p>
                      <button className="social-auth-button" type="button" disabled={!isSupabaseConfigured || authBusy !== null} onClick={() => void signInWithProvider('google')}>
                        <span className="social-auth-google" aria-hidden="true">G</span>
                        {authBusy === 'google' ? 'CONNECTING…' : 'CONTINUE WITH GOOGLE'}
                      </button>
                      <button className="social-auth-button" type="button" disabled={!isSupabaseConfigured || authBusy !== null} onClick={() => void signInWithProvider('facebook')}>
                        <Facebook size={17} aria-hidden="true" />
                        {authBusy === 'facebook' ? 'CONNECTING…' : 'CONTINUE WITH FACEBOOK'}
                      </button>
                      {!isSupabaseConfigured && <p className="checkout-auth-error">Account sign-in is not configured yet.</p>}
                    </>
                  )}
                  {authError && <p className="checkout-auth-error" role="alert">{authError}</p>}
                </section>
                <button className="checkout-disabled" disabled>{session ? 'PAYMENTS NOT ENABLED YET' : 'SIGN IN TO CONTINUE'}</button>
                <button className="keep-shopping" onClick={() => setCartOpen(false)}>CONTINUE EXPLORING</button>
              </div>
            </>
          )}
        </aside>
      </div>}
    </main>
  )
}

export default function App() {
  if (window.location.pathname === '/admin/orders' || window.location.pathname === '/admin/orders/') return <AdminOrders />
  return (window.location.pathname === '/admin' || window.location.pathname === '/admin/') ? <Admin /> : <Storefront />
}
