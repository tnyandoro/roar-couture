const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

export type ProductVariant = {
  id: string
  size: string
  sku: string | null
  stock_quantity: number
  is_active: boolean
}

export type Product = {
  id: string
  slug: string
  name: string
  description: string | null
  price_cents: number
  currency: 'USD' | 'ZAR'
  images: string[]
  product_variants: ProductVariant[]
}

export async function fetchProducts(): Promise<Product[]> {
  const response = await fetch(`${API_BASE_URL}/products`, {
    headers: { Accept: 'application/json' },
  })

  if (!response.ok) {
    throw new Error(`Product request failed (${response.status})`)
  }

  const result = await response.json() as { data: Product[] }
  return result.data
}
