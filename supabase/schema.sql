-- ============================================================================
-- SKEMA DATABASE SUPABASE (GRATIS) - NARASI BOGOR NEWSROOM & AUTO-SCHEDULE
-- Cara pakai: Buka Supabase Dashboard -> SQL Editor -> New Query -> Paste & Run
-- ============================================================================

-- 1. Tabel Antrean & Jadwal Berita
create table if not exists public.news_queue (
  id text primary key,
  status text not null default 'pending_review',
  headline text not null,
  raw_title text,
  topic text,
  stock_category text default 'kota',
  photo_url text,
  photo_candidates jsonb default '[]'::jsonb,
  photo_query text,
  article_excerpt text,
  caption text,
  source_name text,
  source_link text,
  trusted boolean default true,
  published_at timestamptz,
  scheduled_for timestamptz,
  created_at timestamptz default now(),
  verified_at timestamptz,
  rendered_png_url text,
  fb_post_id text,
  publish_mode text,
  publish_message text
);

create index if not exists idx_news_queue_status on public.news_queue (status);
create index if not exists idx_news_queue_created_at on public.news_queue (created_at desc);

-- 2. Tabel Metadata Sistem (menyimpan catatan tarikan terakhir jam 07:00 WIB)
create table if not exists public.system_meta (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

-- 3. Aktifkan Row Level Security & Berikan Hak Akses Penuh ke Backend (service_role)
alter table public.news_queue enable row level security;
alter table public.system_meta enable row level security;

grant usage on schema public to service_role;
grant all on table public.news_queue to service_role;
grant all on table public.system_meta to service_role;

-- 4. Bucket Storage Publik untuk Gambar Frame PNG 1080x1350 yang sudah disetujui
insert into storage.buckets (id, name, public)
values ('scheduled-posts', 'scheduled-posts', true)
on conflict (id) do nothing;

-- Izinkan pembacaan publik pada gambar PNG terjadwal (agar Meta Graph API dapat mengunduh URL gambar jika diperlukan)
drop policy if exists "Public Read Scheduled Posts" on storage.objects;
create policy "Public Read Scheduled Posts"
on storage.objects for select
using ( bucket_id = 'scheduled-posts' );
