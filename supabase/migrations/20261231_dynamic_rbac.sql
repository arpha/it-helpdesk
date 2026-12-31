-- Dynamic Role-Based Access Control (RBAC)
-- Supports custom role creation and dynamic per-role permission matrix

-- 1. Master Roles Table
CREATE TABLE IF NOT EXISTS public.roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    default_unit_scope TEXT CHECK (default_unit_scope IN ('simrs', 'ipsrs')),
    is_system BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Permissions Catalog Table
CREATE TABLE IF NOT EXISTS public.permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    module TEXT NOT NULL,
    route_pattern TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Role-Permission Mapping Table
CREATE TABLE IF NOT EXISTS public.role_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_slug TEXT NOT NULL REFERENCES public.roles(slug) ON UPDATE CASCADE ON DELETE CASCADE,
    permission_code TEXT NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
    is_allowed BOOLEAN NOT NULL DEFAULT false,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (role_slug, permission_code)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON public.role_permissions(role_slug, is_allowed);

-- 4. Helper RPC to add new role slug to public.user_role enum safely
CREATE OR REPLACE FUNCTION public.ensure_user_role_value(role_slug TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    IF role_slug ~ '^[a-z][a-z0-9_]{1,40}$' THEN
        EXECUTE format('ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS %L', role_slug);
    ELSE
        RAISE EXCEPTION 'Invalid role slug format: %', role_slug;
    END IF;
END;
$$;

-- 5. Enable RLS
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='roles' AND policyname='roles_select_auth') THEN
        CREATE POLICY roles_select_auth ON public.roles FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='roles' AND policyname='roles_manage_admin') THEN
        CREATE POLICY roles_manage_admin ON public.roles FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text = 'admin'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='permissions' AND policyname='permissions_select_auth') THEN
        CREATE POLICY permissions_select_auth ON public.permissions FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='permissions' AND policyname='permissions_manage_admin') THEN
        CREATE POLICY permissions_manage_admin ON public.permissions FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text = 'admin'));
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='role_permissions' AND policyname='role_permissions_select_auth') THEN
        CREATE POLICY role_permissions_select_auth ON public.role_permissions FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='role_permissions' AND policyname='role_permissions_manage_admin') THEN
        CREATE POLICY role_permissions_manage_admin ON public.role_permissions FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role::text = 'admin'));
    END IF;
END $$;

-- 6. Seed Default System Roles
INSERT INTO public.roles (slug, name, description, default_unit_scope, is_system) VALUES
    ('admin', 'Administrator', 'Akses penuh seluruh sistem dan pengaturan hak akses', NULL, true),
    ('user', 'Pengguna / Unit', 'Pelapor keluhan dan pemohon layanan unit', NULL, true),
    ('staff_it', 'Staff IT (SIMRS)', 'Teknisi operasional unit SIMRS / IT', 'simrs', true),
    ('manager_it', 'Manager IT (SIMRS)', 'Kepala / Koordinator unit SIMRS / IT', 'simrs', true),
    ('staff_ipsrs', 'Staff IPSRS', 'Teknisi operasional sarana & prasarana (IPSRS)', 'ipsrs', true),
    ('manager_ipsrs', 'Manager IPSRS', 'Kepala / Koordinator unit IPSRS', 'ipsrs', true)
ON CONFLICT (slug) DO NOTHING;

-- 7. Seed Permissions Catalog
INSERT INTO public.permissions (code, name, module, route_pattern, sort_order) VALUES
    ('menu.dashboard', 'Lihat Dashboard', 'Dashboard', '/dashboard', 10),
    ('tickets.view', 'Lihat Semua Tiket', 'Helpdesk', '/tickets', 20),
    ('tickets.create', 'Buat Tiket Baru', 'Helpdesk', NULL, 21),
    ('tickets.edit', 'Edit Tiket', 'Helpdesk', NULL, 22),
    ('tickets.complete', 'Selesaikan Tiket', 'Helpdesk', NULL, 23),
    ('tickets.delete', 'Hapus Tiket', 'Helpdesk', NULL, 24),
    ('tickets.reports.view', 'Lihat Laporan Tiket', 'Helpdesk', '/tickets/reports', 25),
    ('tools.qr.view', 'Akses QR Generator', 'Helpdesk', '/qr-generator', 26),
    ('tools.convert.view', 'Akses Konversi OCR', 'Helpdesk', '/tools/convert', 27),
    ('sop.view', 'Lihat Dokumen SOP', 'SOP & Pedoman', '/sop', 30),
    ('kb.view', 'Lihat Knowledge Base', 'SOP & Pedoman', '/knowledge-base', 31),
    ('reports.view', 'Lihat Semua Laporan', 'Inventaris Laporan', '/reports', 40),
    ('reports.schedules.view', 'Lihat Jadwal Rutin Laporan', 'Inventaris Laporan', '/reports/schedules', 41),
    ('reports.calendar.view', 'Lihat Kalender Deadline', 'Inventaris Laporan', '/reports/calendar', 42),
    ('atk.items.view', 'Lihat Daftar Barang ATK/Material', 'Inventaris & ATK', '/atk/items', 50),
    ('atk.requests.view', 'Lihat Permintaan ATK', 'Inventaris & ATK', '/atk/requests', 51),
    ('atk.purchase.view', 'Lihat Pengadaan Barang', 'Inventaris & ATK', '/atk/purchase', 52),
    ('atk.reports.view', 'Lihat Laporan Pemakaian ATK', 'Inventaris & ATK', '/atk/reports', 53),
    ('atk.opname.view', 'Lihat Stock Opname', 'Inventaris & ATK', '/atk/stock-opname', 54),
    ('assets.view', 'Lihat Daftar Aset', 'Manajemen Aset', '/assets', 60),
    ('assets.categories.view', 'Lihat Kategori Aset', 'Manajemen Aset', '/assets/categories', 61),
    ('assets.maintenance.view', 'Lihat Pemeliharaan Aset', 'Manajemen Aset', '/assets/maintenance', 62),
    ('assets.borrowing.view', 'Lihat Peminjaman Aset', 'Manajemen Aset', '/assets/borrowing', 63),
    ('assets.distribution.view', 'Lihat Distribusi Aset', 'Manajemen Aset', '/assets/distribution', 64),
    ('assets.reports.view', 'Lihat Laporan Aset', 'Manajemen Aset', '/assets/reports', 65),
    ('master.users.view', 'Kelola Data Pengguna', 'Master Data', '/master/users', 70),
    ('master.locations.view', 'Kelola Lokasi & Unit', 'Master Data', '/master/locations', 71),
    ('master.fingerprints.view', 'Kelola Mesin Fingerprint', 'Master Data', '/master/fingerprints', 72),
    ('master.server_logbook.view', 'Kelola Logbook Server', 'Master Data', '/master/server-logbook', 73),
    ('master.ticket_categories.view', 'Kelola Kategori Tiket', 'Master Data', '/master/ticket-categories', 74),
    ('master.roles.manage', 'Kelola Role & Hak Akses', 'Master Data', '/master/roles', 75)
ON CONFLICT (code) DO NOTHING;

-- 8. Seed Default Role Permissions
-- Admin: all permissions
INSERT INTO public.role_permissions (role_slug, permission_code, is_allowed)
SELECT 'admin', code, true FROM public.permissions
ON CONFLICT (role_slug, permission_code) DO NOTHING;

-- Staff IT & Manager IT: all except master.roles.manage
INSERT INTO public.role_permissions (role_slug, permission_code, is_allowed)
SELECT r.slug, p.code, (p.code <> 'master.roles.manage')
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.slug IN ('staff_it', 'manager_it')
ON CONFLICT (role_slug, permission_code) DO NOTHING;

-- Staff IPSRS & Manager IPSRS: all except IT-only tools, SOP/KB, and master.roles.manage
INSERT INTO public.role_permissions (role_slug, permission_code, is_allowed)
SELECT r.slug, p.code, (
    p.code NOT IN (
        'master.roles.manage',
        'sop.view',
        'kb.view',
        'tools.convert.view',
        'master.fingerprints.view',
        'master.server_logbook.view'
    )
)
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.slug IN ('staff_ipsrs', 'manager_ipsrs')
ON CONFLICT (role_slug, permission_code) DO NOTHING;

-- User: dashboard, QR generator, Inventaris Laporan
INSERT INTO public.role_permissions (role_slug, permission_code, is_allowed)
SELECT 'user', p.code, (
    p.code IN (
        'menu.dashboard',
        'tools.qr.view',
        'reports.view',
        'reports.schedules.view',
        'reports.calendar.view'
    )
)
FROM public.permissions p
ON CONFLICT (role_slug, permission_code) DO NOTHING;
