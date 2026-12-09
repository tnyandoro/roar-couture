-- ROAR COUTURE initial commerce schema.
-- Run this migration in the Supabase SQL Editor before configuring the API.

create extension if not exists pgcrypto;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'ZAR')),
  images text[] not null default '{}',
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null,
  sku text unique,
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, size)
);

create index if not exists idx_products_active_created on public.products (is_active, created_at desc);
create index if not exists idx_product_variants_product on public.product_variants (product_id);

-- Public catalogue reads are allowed; all writes remain server-side.
alter table public.products enable row level security;
alter table public.product_variants enable row level security;

drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select
  using (is_active = true);

drop policy if exists "Public can read active variants of active products" on public.product_variants;
create policy "Public can read active variants of active products"
  on public.product_variants for select
  using (is_active = true and exists (
    select 1 from public.products
    where products.id = product_variants.product_id and products.is_active = true
  ));
