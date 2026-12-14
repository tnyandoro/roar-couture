-- Physical stock must always cover quantities reserved by pending orders.
-- This database constraint closes the race between admin edits and order creation.

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'product_variants_stock_covers_reservations'
      and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint product_variants_stock_covers_reservations
      check (stock_quantity >= reserved_quantity);
  end if;
end $$;
