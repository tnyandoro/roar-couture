-- ROAR COUTURE curated storefront collections.
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products
  add column if not exists collection_id uuid references public.collections(id) on delete set null;

create index if not exists idx_products_collection on public.products(collection_id, is_active);
create index if not exists idx_collections_active_order on public.collections(is_active, sort_order);

alter table public.collections enable row level security;
drop policy if exists "Public can read active collections" on public.collections;
create policy "Public can read active collections"
  on public.collections for select using (is_active = true);

insert into public.collections (slug, name, description, sort_order)
values
  ('new-arrivals', 'New Arrivals', 'The latest pieces selected for the ROAR edit.', 1),
  ('dresses', 'Dresses', 'Considered silhouettes for every kind of occasion.', 2),
  ('two-piece-sets', 'Two-Piece Sets', 'Coordinated pieces with a confident point of view.', 3),
  ('occasion-wear', 'Occasion Wear', 'Distinctive looks for moments worth dressing for.', 4),
  ('accessories', 'Accessories', 'The finishing details that make a look your own.', 5)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  sort_order = excluded.sort_order;
