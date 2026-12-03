-- ============================================================================
-- SI-MANTAP (IT Helpdesk & Asset Management) — ALL MIGRATIONS COMBINED
-- ============================================================================
-- Gabungan seluruh file schema & migration dari folder `supabase/` dan
-- `supabase/migrations/` ke dalam satu file secara berurutan & idempoten
-- (aman dijalankan ulang tanpa menghapus data yang sudah ada).
--
-- Catatan:
-- - File sumber asli di `supabase/`, `supabase/migrations/`, dan
--   `src/app/migrations/` TIDAK dihapus.
-- - Disusun sesuai urutan dependensi tabel, fungsi, RLS, index, dan storage.
-- - Mencakup seluruh 29 file SQL aktif (2 initial/app migrations + 4 base schema
--   + 23 file di `supabase/migrations/`). (`auth_profiles_001.sql` tidak
--   disertakan karena merupakan draf lama yang sudah digantikan oleh
--   `001_initial_schema.sql` & `fix_handle_new_user_trigger.sql`).
-- ============================================================================


-- ============================================================================
-- 0. SOURCE: src/app/migrations/001_initial_schema.sql
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
        CREATE TYPE user_role AS ENUM ('admin', 'user', 'staff_it', 'manager_it');
    END IF;
END $$;

DO $$
BEGIN
    IF to_regclass('public.departments') IS NULL AND to_regclass('public.locations') IS NULL THEN
        CREATE TABLE public.departments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name TEXT NOT NULL,
            description TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    email TEXT,
    role user_role NOT NULL DEFAULT 'user',
    department_id UUID,
    avatar_url TEXT,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles are viewable by authenticated users" ON public.profiles
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
    FOR UPDATE TO authenticated USING (auth.uid() = id);

DO $$
BEGIN
    IF to_regclass('public.departments') IS NOT NULL THEN
        ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

        DROP POLICY IF EXISTS "Departments are viewable by authenticated users" ON public.departments;
        CREATE POLICY "Departments are viewable by authenticated users" ON public.departments
            FOR SELECT TO authenticated USING (true);

        DROP POLICY IF EXISTS "Admins can manage departments" ON public.departments;
        CREATE POLICY "Admins can manage departments" ON public.departments
            FOR ALL TO authenticated USING (
                EXISTS (
                    SELECT 1 FROM public.profiles
                    WHERE profiles.id = auth.uid()
                    AND profiles.role = 'admin'
                )
            );
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_profiles_updated_at ON public.profiles;
CREATE TRIGGER update_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DO $$
BEGIN
    IF to_regclass('public.departments') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS update_departments_updated_at ON public.departments;
        CREATE TRIGGER update_departments_updated_at
            BEFORE UPDATE ON public.departments
            FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

        IF NOT EXISTS (SELECT 1 FROM public.departments LIMIT 1) THEN
            INSERT INTO public.departments (name, description) VALUES
                ('IT', 'Information Technology Department'),
                ('HRD', 'Human Resources Department'),
                ('Keuangan', 'Finance Department'),
                ('Farmasi', 'Pharmacy Department'),
                ('Rawat Inap', 'Inpatient Department'),
                ('Rawat Jalan', 'Outpatient Department'),
                ('IGD', 'Emergency Department');
        END IF;
    END IF;
END $$;


-- ============================================================================
-- 1. SOURCE: supabase/atk_schema.sql
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'item_type') THEN
        CREATE TYPE item_type AS ENUM ('atk', 'consumable', 'sparepart');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'atk_request_status') THEN
        CREATE TYPE atk_request_status AS ENUM ('pending', 'approved', 'rejected', 'completed');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'purchase_status') THEN
        CREATE TYPE purchase_status AS ENUM ('draft', 'submitted', 'approved', 'purchased');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'atk_stock_type') THEN
        CREATE TYPE atk_stock_type AS ENUM ('in', 'out', 'adjustment');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.atk_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    type item_type NOT NULL DEFAULT 'atk',
    name VARCHAR(255) NOT NULL,
    description TEXT,
    unit VARCHAR(50) NOT NULL,
    price DECIMAL(15,2) DEFAULT 0,
    stock_quantity INTEGER DEFAULT 0,
    min_stock INTEGER DEFAULT 5,
    image_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

DO $$
BEGIN
    IF to_regclass('public.atk_requests') IS NULL THEN
        IF to_regclass('public.departments') IS NOT NULL THEN
            CREATE TABLE public.atk_requests (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                requester_id UUID REFERENCES public.profiles(id),
                department_id UUID REFERENCES public.departments(id),
                status atk_request_status DEFAULT 'pending',
                notes TEXT,
                approved_by UUID REFERENCES public.profiles(id),
                approved_at TIMESTAMPTZ,
                approval_signature_url TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        ELSE
            CREATE TABLE public.atk_requests (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                requester_id UUID REFERENCES public.profiles(id),
                location_id UUID REFERENCES public.locations(id),
                status atk_request_status DEFAULT 'pending',
                notes TEXT,
                approved_by UUID REFERENCES public.profiles(id),
                approved_at TIMESTAMPTZ,
                approval_signature_url TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        END IF;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.atk_request_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    request_id UUID REFERENCES public.atk_requests(id) ON DELETE CASCADE,
    item_id UUID REFERENCES public.atk_items(id),
    quantity INTEGER NOT NULL,
    approved_quantity INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.atk_purchase_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    title VARCHAR(255) NOT NULL,
    status purchase_status DEFAULT 'draft',
    total_amount DECIMAL(15,2) DEFAULT 0,
    notes TEXT,
    created_by UUID REFERENCES public.profiles(id),
    approved_by UUID REFERENCES public.profiles(id),
    approved_at TIMESTAMPTZ,
    approval_signature_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.atk_purchase_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    purchase_id UUID REFERENCES public.atk_purchase_requests(id) ON DELETE CASCADE,
    item_id UUID REFERENCES public.atk_items(id),
    quantity INTEGER NOT NULL,
    price DECIMAL(15,2) NOT NULL,
    subtotal DECIMAL(15,2) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.atk_stock_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    item_id UUID REFERENCES public.atk_items(id) ON DELETE CASCADE,
    type atk_stock_type NOT NULL,
    quantity INTEGER NOT NULL,
    reference_id UUID,
    notes TEXT,
    created_by UUID REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.atk_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atk_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atk_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atk_purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atk_purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.atk_stock_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all for authenticated" ON public.atk_items;
CREATE POLICY "Allow all for authenticated" ON public.atk_items FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for authenticated" ON public.atk_requests;
CREATE POLICY "Allow all for authenticated" ON public.atk_requests FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for authenticated" ON public.atk_request_items;
CREATE POLICY "Allow all for authenticated" ON public.atk_request_items FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for authenticated" ON public.atk_purchase_requests;
CREATE POLICY "Allow all for authenticated" ON public.atk_purchase_requests FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for authenticated" ON public.atk_purchase_items;
CREATE POLICY "Allow all for authenticated" ON public.atk_purchase_items FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all for authenticated" ON public.atk_stock_history;
CREATE POLICY "Allow all for authenticated" ON public.atk_stock_history FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE 'plpgsql';

DROP TRIGGER IF EXISTS update_atk_items_updated_at ON public.atk_items;
CREATE TRIGGER update_atk_items_updated_at
    BEFORE UPDATE ON public.atk_items
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_atk_requests_updated_at ON public.atk_requests;
CREATE TRIGGER update_atk_requests_updated_at
    BEFORE UPDATE ON public.atk_requests
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_atk_purchase_requests_updated_at ON public.atk_purchase_requests;
CREATE TRIGGER update_atk_purchase_requests_updated_at
    BEFORE UPDATE ON public.atk_purchase_requests
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


-- ============================================================================
-- 2. SOURCE: supabase/assets_schema.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.asset_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'asset_categories_name_key') THEN
        ALTER TABLE public.asset_categories ADD CONSTRAINT asset_categories_name_key UNIQUE (name);
    END IF;
END $$;

INSERT INTO public.asset_categories (name, description) VALUES
    ('Komputer', 'PC Desktop dan Workstation'),
    ('Laptop', 'Laptop dan Notebook'),
    ('Printer', 'Printer, MFP, dan Plotter'),
    ('Scanner', 'Scanner dokumen'),
    ('Peripheral', 'Mouse, Keyboard, Monitor, dll')
ON CONFLICT (name) DO NOTHING;

DO $$
BEGIN
    IF to_regclass('public.assets') IS NULL THEN
        IF to_regclass('public.departments') IS NOT NULL THEN
            CREATE TABLE public.assets (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                asset_code VARCHAR(50) UNIQUE NOT NULL,
                category_id UUID REFERENCES public.asset_categories(id) ON DELETE SET NULL,
                name VARCHAR(255) NOT NULL,
                brand VARCHAR(100),
                model VARCHAR(100),
                serial_number VARCHAR(100),
                purchase_date DATE,
                purchase_price DECIMAL(15,2) DEFAULT 0,
                warranty_expiry DATE,
                useful_life_years INTEGER DEFAULT 5,
                status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'damage', 'disposed')),
                condition VARCHAR(20) DEFAULT 'good' CHECK (condition IN ('good', 'fair', 'poor')),
                location VARCHAR(255),
                department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
                assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
                image_url TEXT,
                qr_code_url TEXT,
                notes TEXT,
                created_by UUID REFERENCES public.profiles(id),
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        ELSE
            CREATE TABLE public.assets (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                asset_code VARCHAR(50) UNIQUE NOT NULL,
                category_id UUID REFERENCES public.asset_categories(id) ON DELETE SET NULL,
                name VARCHAR(255) NOT NULL,
                brand VARCHAR(100),
                model VARCHAR(100),
                serial_number VARCHAR(100),
                purchase_date DATE,
                warranty_expiry DATE,
                useful_life_years INTEGER DEFAULT 5,
                status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'damage', 'disposed')),
                condition VARCHAR(20) DEFAULT 'good' CHECK (condition IN ('good', 'fair', 'poor')),
                location VARCHAR(255),
                location_id UUID REFERENCES public.locations(id) ON DELETE SET NULL,
                assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
                image_url TEXT,
                qr_code_url TEXT,
                notes TEXT,
                created_by UUID REFERENCES public.profiles(id),
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        END IF;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.asset_maintenance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES public.assets(id) ON DELETE CASCADE,
    type VARCHAR(50) CHECK (type IN ('repair', 'upgrade', 'cleaning', 'inspection')),
    description TEXT,
    cost DECIMAL(15,2) DEFAULT 0,
    performed_by VARCHAR(255),
    performed_at DATE,
    next_maintenance DATE,
    notes TEXT,
    created_by UUID REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assets_category ON public.assets(category_id);
CREATE INDEX IF NOT EXISTS idx_assets_status ON public.assets(status);
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='assets' AND column_name='department_id') THEN
        CREATE INDEX IF NOT EXISTS idx_assets_department ON public.assets(department_id);
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_assets_assigned_to ON public.assets(assigned_to);
CREATE INDEX IF NOT EXISTS idx_assets_code ON public.assets(asset_code);
CREATE INDEX IF NOT EXISTS idx_maintenance_asset ON public.asset_maintenance(asset_id);

ALTER TABLE public.asset_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_maintenance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "asset_categories_all" ON public.asset_categories;
CREATE POLICY "asset_categories_all" ON public.asset_categories FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "assets_all" ON public.assets;
CREATE POLICY "assets_all" ON public.assets FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "asset_maintenance_all" ON public.asset_maintenance;
CREATE POLICY "asset_maintenance_all" ON public.asset_maintenance FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.update_assets_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS assets_updated_at ON public.assets;
CREATE TRIGGER assets_updated_at
    BEFORE UPDATE ON public.assets
    FOR EACH ROW
    EXECUTE FUNCTION public.update_assets_updated_at();


-- ============================================================================
-- 3. SOURCE: supabase/tickets_schema.sql
-- ============================================================================
DO $$
BEGIN
    IF to_regclass('public.tickets') IS NULL THEN
        IF to_regclass('public.departments') IS NOT NULL THEN
            CREATE TABLE public.tickets (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                title TEXT NOT NULL,
                description TEXT,
                category TEXT NOT NULL CHECK (category IN ('hardware', 'software', 'data', 'network')),
                priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
                status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'in_progress', 'resolved', 'closed')),
                created_by UUID NOT NULL REFERENCES public.profiles(id),
                assigned_to UUID REFERENCES public.profiles(id),
                department_id UUID REFERENCES public.departments(id),
                asset_id UUID REFERENCES public.assets(id),
                resolution_notes TEXT,
                resolved_at TIMESTAMPTZ,
                resolved_by UUID REFERENCES public.profiles(id),
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        ELSE
            CREATE TABLE public.tickets (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                title TEXT NOT NULL,
                description TEXT,
                category TEXT NOT NULL CHECK (category IN ('hardware', 'software', 'data', 'network')),
                priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
                status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'in_progress', 'resolved', 'closed')),
                created_by UUID NOT NULL REFERENCES public.profiles(id),
                assigned_to UUID REFERENCES public.profiles(id),
                location_id UUID REFERENCES public.locations(id),
                asset_id UUID REFERENCES public.assets(id),
                resolution_notes TEXT,
                resolved_at TIMESTAMPTZ,
                resolved_by UUID REFERENCES public.profiles(id),
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        END IF;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.ticket_parts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.atk_items(id),
    quantity INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_by ON public.tickets(created_by);
CREATE INDEX IF NOT EXISTS idx_tickets_assigned_to ON public.tickets(assigned_to);
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tickets' AND column_name='department_id') THEN
        CREATE INDEX IF NOT EXISTS idx_tickets_department ON public.tickets(department_id);
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_ticket_parts_ticket ON public.ticket_parts(ticket_id);

ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_parts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own tickets" ON public.tickets;
CREATE POLICY "Users can view own tickets" ON public.tickets
    FOR SELECT USING (auth.uid() = created_by);

DROP POLICY IF EXISTS "Staff can view all tickets" ON public.tickets;
CREATE POLICY "Staff can view all tickets" ON public.tickets
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid()
            AND role IN ('admin', 'staff_it', 'manager_it')
        )
    );

DROP POLICY IF EXISTS "Users can create tickets" ON public.tickets;
CREATE POLICY "Users can create tickets" ON public.tickets
    FOR INSERT WITH CHECK (auth.uid() = created_by);

DROP POLICY IF EXISTS "Staff can update tickets" ON public.tickets;
CREATE POLICY "Staff can update tickets" ON public.tickets
    FOR UPDATE USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid()
            AND role IN ('admin', 'staff_it', 'manager_it')
        )
    );

DROP POLICY IF EXISTS "Staff can manage ticket parts" ON public.ticket_parts;
CREATE POLICY "Staff can manage ticket parts" ON public.ticket_parts
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid()
            AND role IN ('admin', 'staff_it', 'manager_it')
        )
    );

CREATE OR REPLACE FUNCTION public.update_tickets_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tickets_updated_at ON public.tickets;
CREATE TRIGGER tickets_updated_at
    BEFORE UPDATE ON public.tickets
    FOR EACH ROW
    EXECUTE FUNCTION public.update_tickets_updated_at();

COMMENT ON TABLE public.tickets IS 'IT Helpdesk support tickets';
COMMENT ON TABLE public.ticket_parts IS 'Parts/spareparts used for ticket resolution';


-- ============================================================================
-- 4. SOURCE: supabase/whatsapp_schema.sql
-- ============================================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS whatsapp_phone VARCHAR(20);
ALTER TABLE public.atk_requests ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'web';

CREATE INDEX IF NOT EXISTS idx_profiles_whatsapp_phone ON public.profiles(whatsapp_phone);

COMMENT ON COLUMN public.profiles.whatsapp_phone IS 'User WhatsApp phone number for ATK request via WhatsApp';
COMMENT ON COLUMN public.atk_requests.source IS 'Request source: web or whatsapp';


-- ============================================================================
-- 4B. SOURCE: src/app/migrations/002_add_barcode_status.sql
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'barcode_status_type') THEN
        CREATE TYPE barcode_status_type AS ENUM ('not_printed', 'printed', 'installed');
    END IF;
END $$;

ALTER TABLE public.assets
    ADD COLUMN IF NOT EXISTS barcode_status barcode_status_type DEFAULT 'not_printed';


-- ============================================================================
-- 5. SOURCE: supabase/migrations/add_username_to_profiles.sql
-- ============================================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username VARCHAR(50) UNIQUE;

UPDATE public.profiles
SET username = LOWER(REPLACE(COALESCE(NULLIF(TRIM(full_name), ''), 'user.' || SUBSTRING(id::text, 1, 6)), ' ', '.'))
WHERE username IS NULL;

DO $$
DECLARE
    dup_record RECORD;
    counter INT;
    new_username VARCHAR(50);
BEGIN
    FOR dup_record IN
        SELECT id, username
        FROM public.profiles
        WHERE username IN (
            SELECT username FROM public.profiles GROUP BY username HAVING COUNT(*) > 1
        )
        ORDER BY created_at
    LOOP
        SELECT COUNT(*) INTO counter
        FROM public.profiles
        WHERE username LIKE dup_record.username || '%'
        AND id != dup_record.id;

        IF counter > 0 THEN
            new_username := dup_record.username || counter::TEXT;
            UPDATE public.profiles SET username = new_username WHERE id = dup_record.id;
        END IF;
    END LOOP;
END $$;

ALTER TABLE public.profiles ALTER COLUMN username SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_username ON public.profiles(username);


-- ============================================================================
-- 6. SOURCE: supabase/migrations/fix_handle_new_user_trigger.sql
-- ============================================================================
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
    new_username VARCHAR(50);
    base_username VARCHAR(50);
    counter INT := 0;
BEGIN
    IF NEW.raw_user_meta_data->>'full_name' IS NOT NULL THEN
        base_username := LOWER(REPLACE(NEW.raw_user_meta_data->>'full_name', ' ', '.'));
    ELSE
        base_username := SPLIT_PART(NEW.email, '@', 1);
    END IF;

    new_username := base_username;
    WHILE EXISTS (SELECT 1 FROM public.profiles WHERE username = new_username) LOOP
        counter := counter + 1;
        new_username := base_username || counter::TEXT;
    END LOOP;

    INSERT INTO public.profiles (id, full_name, email, role, username)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', SPLIT_PART(NEW.email, '@', 1)),
        NEW.email,
        'user',
        new_username
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- ============================================================================
-- 7. SOURCE: supabase/migrations/change_atk_to_consumable.sql
-- ============================================================================
ALTER TYPE item_type ADD VALUE IF NOT EXISTS 'consumable';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.atk_items WHERE type::text = 'atk') THEN
        UPDATE public.atk_items
        SET type = 'consumable'
        WHERE type::text = 'atk';
    END IF;
END $$;


-- ============================================================================
-- 8. SOURCE: supabase/migrations/add_is_active_atk_items.sql
-- ============================================================================
ALTER TABLE public.atk_items ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true NOT NULL;
UPDATE public.atk_items SET is_active = true WHERE is_active IS NULL;


-- ============================================================================
-- 9. SOURCE: supabase/migrations/add_asset_assignments.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.asset_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES public.assets(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ DEFAULT NOW(),
    returned_at TIMESTAMPTZ,
    notes TEXT,
    assigned_by UUID REFERENCES public.profiles(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_asset_assignments_asset ON public.asset_assignments(asset_id);
CREATE INDEX IF NOT EXISTS idx_asset_assignments_user ON public.asset_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_asset_assignments_assigned_at ON public.asset_assignments(assigned_at DESC);

ALTER TABLE public.asset_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "asset_assignments_all" ON public.asset_assignments;
CREATE POLICY "asset_assignments_all" ON public.asset_assignments
    FOR ALL TO authenticated
    USING (true)
    WITH CHECK (true);

ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS ownership_status TEXT DEFAULT 'purchase' CHECK (ownership_status IN ('purchase', 'rent'));
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS specifications JSONB DEFAULT '{}';
CREATE INDEX IF NOT EXISTS idx_assets_specs ON public.assets USING GIN (specifications);

INSERT INTO public.asset_categories (name, description) VALUES
    ('CPU', 'Unit CPU/Desktop'),
    ('Komputer', 'Laptop atau All-in-One'),
    ('Laptop', 'Laptop'),
    ('Monitor', 'Monitor'),
    ('Server', 'Server'),
    ('UPS', 'Uninterruptible Power Supply'),
    ('Printer', 'Printer'),
    ('Scanner', 'Scanner'),
    ('Harddisk Eksternal', 'External Storage'),
    ('Webcam', 'Webcam'),
    ('Fingerprint', 'Fingerprint Scanner'),
    ('Wacom', 'Drawing Tablet'),
    ('Proyektor', 'Proyektor'),
    ('Peripheral Lainnya', 'Peripheral Lainnya')
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_department_id_fkey;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS department_id;

ALTER TABLE IF EXISTS public.departments RENAME TO locations;

ALTER TABLE public.assets DROP COLUMN IF EXISTS purchase_price;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='assets' AND column_name='department_id') THEN
        ALTER TABLE public.assets RENAME COLUMN department_id TO location_id;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tickets' AND column_name='department_id') THEN
        ALTER TABLE public.tickets RENAME COLUMN department_id TO location_id;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='atk_requests' AND column_name='department_id') THEN
        ALTER TABLE public.atk_requests RENAME COLUMN department_id TO location_id;
    END IF;
END $$;

ALTER TABLE public.atk_requests ADD COLUMN IF NOT EXISTS ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL;
ALTER TABLE public.atk_requests ADD COLUMN IF NOT EXISTS document_url TEXT;
ALTER TABLE public.atk_requests ADD COLUMN IF NOT EXISTS document_number TEXT;

CREATE TABLE IF NOT EXISTS public.atk_predictions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID REFERENCES public.atk_items(id) ON DELETE CASCADE,
    avg_daily_usage FLOAT NOT NULL DEFAULT 0,
    days_until_min_stock INT,
    predicted_min_date DATE,
    recommendation TEXT,
    confidence FLOAT DEFAULT 0,
    calculated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    UNIQUE(item_id)
);


-- ============================================================================
-- 10. SOURCE: supabase/migrations/add_atk_item_analytics.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.atk_item_analytics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID REFERENCES public.atk_items(id) ON DELETE CASCADE,
    days_since_last_out INTEGER DEFAULT 0,
    total_out_30d INTEGER DEFAULT 0,
    total_out_90d INTEGER DEFAULT 0,
    avg_daily_usage DECIMAL(10,4) DEFAULT 0,
    turnover_rate DECIMAL(10,4) DEFAULT 0,
    health_status TEXT DEFAULT 'unknown' CHECK (health_status IN ('healthy', 'slow', 'dead', 'unknown')),
    last_out_date TIMESTAMPTZ,
    calculated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(item_id)
);

CREATE INDEX IF NOT EXISTS idx_atk_item_analytics_item_id ON public.atk_item_analytics(item_id);
CREATE INDEX IF NOT EXISTS idx_atk_item_analytics_health_status ON public.atk_item_analytics(health_status);

ALTER TABLE public.atk_item_analytics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated users to read atk_item_analytics" ON public.atk_item_analytics;
CREATE POLICY "Allow authenticated users to read atk_item_analytics"
    ON public.atk_item_analytics FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated users to insert atk_item_analytics" ON public.atk_item_analytics;
CREATE POLICY "Allow authenticated users to insert atk_item_analytics"
    ON public.atk_item_analytics FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated users to update atk_item_analytics" ON public.atk_item_analytics;
CREATE POLICY "Allow authenticated users to update atk_item_analytics"
    ON public.atk_item_analytics FOR UPDATE TO authenticated USING (true) WITH CHECK (true);


-- ============================================================================
-- 11. SOURCE: supabase/migrations/add_prediction_enhancements.sql
-- ============================================================================
ALTER TABLE public.atk_predictions ADD COLUMN IF NOT EXISTS trend TEXT DEFAULT 'stable';
ALTER TABLE public.atk_predictions ADD COLUMN IF NOT EXISTS trend_percentage DECIMAL(10,2) DEFAULT 0;
ALTER TABLE public.atk_predictions ADD COLUMN IF NOT EXISTS peak_day TEXT;
ALTER TABLE public.atk_predictions ADD COLUMN IF NOT EXISTS month_end_multiplier DECIMAL(10,2) DEFAULT 1;
ALTER TABLE public.atk_predictions ADD COLUMN IF NOT EXISTS usage_lower DECIMAL(10,4);
ALTER TABLE public.atk_predictions ADD COLUMN IF NOT EXISTS usage_upper DECIMAL(10,4);


-- ============================================================================
-- 12. SOURCE: supabase/migrations/add_reorder_recommendations.sql
-- ============================================================================
ALTER TABLE public.atk_items ADD COLUMN IF NOT EXISTS lead_time_days INTEGER DEFAULT 14;
ALTER TABLE public.atk_items ADD COLUMN IF NOT EXISTS reorder_point INTEGER;
ALTER TABLE public.atk_items ADD COLUMN IF NOT EXISTS suggested_order_qty INTEGER;

CREATE TABLE IF NOT EXISTS public.atk_reorder_recommendations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id UUID REFERENCES public.atk_items(id) ON DELETE CASCADE,
    current_stock INTEGER NOT NULL,
    avg_daily_usage DECIMAL(10,4) NOT NULL,
    reorder_point INTEGER NOT NULL,
    suggested_qty INTEGER NOT NULL,
    days_until_reorder INTEGER NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('urgent', 'soon', 'planned', 'safe')),
    estimated_stockout_date DATE,
    calculated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(item_id)
);

CREATE INDEX IF NOT EXISTS idx_atk_reorder_item_id ON public.atk_reorder_recommendations(item_id);
CREATE INDEX IF NOT EXISTS idx_atk_reorder_priority ON public.atk_reorder_recommendations(priority);

ALTER TABLE public.atk_reorder_recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated users to read atk_reorder_recommendations" ON public.atk_reorder_recommendations;
CREATE POLICY "Allow authenticated users to read atk_reorder_recommendations"
    ON public.atk_reorder_recommendations FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated users to insert atk_reorder_recommendations" ON public.atk_reorder_recommendations;
CREATE POLICY "Allow authenticated users to insert atk_reorder_recommendations"
    ON public.atk_reorder_recommendations FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated users to update atk_reorder_recommendations" ON public.atk_reorder_recommendations;
CREATE POLICY "Allow authenticated users to update atk_reorder_recommendations"
    ON public.atk_reorder_recommendations FOR UPDATE TO authenticated USING (true) WITH CHECK (true);


-- ============================================================================
-- 13. SOURCE: supabase/migrations/add_fingerprints.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fingerprints (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    finger_picu TEXT,
    finger_vk TEXT,
    finger_neo1 TEXT,
    finger_neo2 TEXT,
    finger_absensi TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id)
);

ALTER TABLE public.fingerprints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Fingerprints are viewable by authenticated users" ON public.fingerprints;
CREATE POLICY "Fingerprints are viewable by authenticated users" ON public.fingerprints
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins can manage fingerprints" ON public.fingerprints;
CREATE POLICY "Admins can manage fingerprints" ON public.fingerprints
    FOR ALL TO authenticated USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid()
            AND profiles.role = 'admin'
        )
    );

DROP TRIGGER IF EXISTS update_fingerprints_updated_at ON public.fingerprints;
CREATE TRIGGER update_fingerprints_updated_at
    BEFORE UPDATE ON public.fingerprints
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


-- ============================================================================
-- 14. SOURCE: supabase/migrations/add_dynamic_fingerprint_machines.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fingerprint_machines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    location TEXT,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO public.fingerprint_machines (name, code, location, is_active)
VALUES
    ('Mesin Finger PICU', 'picu', 'Ruang PICU', true),
    ('Mesin Finger VK', 'vk', 'Ruang VK / Bersalin', true),
    ('Mesin Finger Neo 1', 'neo1', 'Ruang Perinatologi / Neo 1', true),
    ('Mesin Finger Neo 2', 'neo2', 'Ruang Perinatologi / Neo 2', true),
    ('Mesin Finger Absensi', 'absensi', 'Lobi Utama / Absensi', true)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name, location = EXCLUDED.location;

ALTER TABLE public.fingerprints ADD COLUMN IF NOT EXISTS name TEXT;

UPDATE public.fingerprints
SET name = profiles.full_name
FROM public.profiles
WHERE fingerprints.user_id = profiles.id
  AND (fingerprints.name IS NULL OR fingerprints.name = '');

UPDATE public.fingerprints
SET name = 'Pegawai ' || SUBSTRING(id::text, 1, 6)
WHERE name IS NULL OR name = '';

ALTER TABLE public.fingerprints ALTER COLUMN name SET NOT NULL;
ALTER TABLE public.fingerprints ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.fingerprints DROP CONSTRAINT IF EXISTS fingerprints_user_id_key;

DROP INDEX IF EXISTS fingerprints_user_id_unique;
CREATE UNIQUE INDEX fingerprints_user_id_unique ON public.fingerprints(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.fingerprint_machine_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fingerprint_id UUID NOT NULL REFERENCES public.fingerprints(id) ON DELETE CASCADE,
    machine_id UUID NOT NULL REFERENCES public.fingerprint_machines(id) ON DELETE CASCADE,
    finger_id TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_fingerprint_machine UNIQUE(fingerprint_id, machine_id),
    CONSTRAINT uq_machine_finger_id UNIQUE(machine_id, finger_id)
);

INSERT INTO public.fingerprint_machine_entries (fingerprint_id, machine_id, finger_id)
SELECT f.id, m.id, f.finger_picu
FROM public.fingerprints f
CROSS JOIN public.fingerprint_machines m
WHERE m.code = 'picu' AND f.finger_picu IS NOT NULL AND TRIM(f.finger_picu) <> ''
ON CONFLICT (fingerprint_id, machine_id) DO UPDATE SET finger_id = EXCLUDED.finger_id;

INSERT INTO public.fingerprint_machine_entries (fingerprint_id, machine_id, finger_id)
SELECT f.id, m.id, f.finger_vk
FROM public.fingerprints f
CROSS JOIN public.fingerprint_machines m
WHERE m.code = 'vk' AND f.finger_vk IS NOT NULL AND TRIM(f.finger_vk) <> ''
ON CONFLICT (fingerprint_id, machine_id) DO UPDATE SET finger_id = EXCLUDED.finger_id;

INSERT INTO public.fingerprint_machine_entries (fingerprint_id, machine_id, finger_id)
SELECT f.id, m.id, f.finger_neo1
FROM public.fingerprints f
CROSS JOIN public.fingerprint_machines m
WHERE m.code = 'neo1' AND f.finger_neo1 IS NOT NULL AND TRIM(f.finger_neo1) <> ''
ON CONFLICT (fingerprint_id, machine_id) DO UPDATE SET finger_id = EXCLUDED.finger_id;

INSERT INTO public.fingerprint_machine_entries (fingerprint_id, machine_id, finger_id)
SELECT f.id, m.id, f.finger_neo2
FROM public.fingerprints f
CROSS JOIN public.fingerprint_machines m
WHERE m.code = 'neo2' AND f.finger_neo2 IS NOT NULL AND TRIM(f.finger_neo2) <> ''
ON CONFLICT (fingerprint_id, machine_id) DO UPDATE SET finger_id = EXCLUDED.finger_id;

INSERT INTO public.fingerprint_machine_entries (fingerprint_id, machine_id, finger_id)
SELECT f.id, m.id, f.finger_absensi
FROM public.fingerprints f
CROSS JOIN public.fingerprint_machines m
WHERE m.code = 'absensi' AND f.finger_absensi IS NOT NULL AND TRIM(f.finger_absensi) <> ''
ON CONFLICT (fingerprint_id, machine_id) DO UPDATE SET finger_id = EXCLUDED.finger_id;

ALTER TABLE public.fingerprint_machines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fingerprint_machine_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Active machines are viewable by everyone" ON public.fingerprint_machines;
CREATE POLICY "Active machines are viewable by everyone" ON public.fingerprint_machines
    FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Authenticated users view all machines" ON public.fingerprint_machines;
CREATE POLICY "Authenticated users view all machines" ON public.fingerprint_machines
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Admins can manage machines" ON public.fingerprint_machines;
CREATE POLICY "Admins can manage machines" ON public.fingerprint_machines
    FOR ALL TO authenticated USING (
        EXISTS (
            SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
        )
    );

DROP POLICY IF EXISTS "Fingerprint entries viewable by everyone" ON public.fingerprint_machine_entries;
CREATE POLICY "Fingerprint entries viewable by everyone" ON public.fingerprint_machine_entries
    FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admins can manage fingerprint entries" ON public.fingerprint_machine_entries;
CREATE POLICY "Admins can manage fingerprint entries" ON public.fingerprint_machine_entries
    FOR ALL TO authenticated USING (
        EXISTS (
            SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
        )
    );

DROP POLICY IF EXISTS "Fingerprints viewable by everyone" ON public.fingerprints;
CREATE POLICY "Fingerprints viewable by everyone" ON public.fingerprints
    FOR SELECT USING (true);


-- ============================================================================
-- 15. SOURCE: supabase/migrations/20260101_stock_opname.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.stock_opname_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_code TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_progress', 'completed', 'cancelled')),
    notes TEXT,
    created_by UUID REFERENCES public.profiles(id),
    completed_by UUID REFERENCES public.profiles(id),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.stock_opname_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.stock_opname_sessions(id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES public.atk_items(id),
    system_quantity INT NOT NULL DEFAULT 0,
    physical_quantity INT,
    difference INT GENERATED ALWAYS AS (COALESCE(physical_quantity, 0) - system_quantity) STORED,
    notes TEXT,
    counted_by UUID REFERENCES public.profiles(id),
    counted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_opname_items_session ON public.stock_opname_items(session_id);
CREATE INDEX IF NOT EXISTS idx_stock_opname_items_item ON public.stock_opname_items(item_id);

ALTER TABLE public.stock_opname_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_opname_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated users to view stock opname sessions" ON public.stock_opname_sessions;
CREATE POLICY "Allow authenticated users to view stock opname sessions"
    ON public.stock_opname_sessions FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated users to insert stock opname sessions" ON public.stock_opname_sessions;
CREATE POLICY "Allow authenticated users to insert stock opname sessions"
    ON public.stock_opname_sessions FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated users to update stock opname sessions" ON public.stock_opname_sessions;
CREATE POLICY "Allow authenticated users to update stock opname sessions"
    ON public.stock_opname_sessions FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated users to view stock opname items" ON public.stock_opname_items;
CREATE POLICY "Allow authenticated users to view stock opname items"
    ON public.stock_opname_items FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated users to insert stock opname items" ON public.stock_opname_items;
CREATE POLICY "Allow authenticated users to insert stock opname items"
    ON public.stock_opname_items FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated users to update stock opname items" ON public.stock_opname_items;
CREATE POLICY "Allow authenticated users to update stock opname items"
    ON public.stock_opname_items FOR UPDATE TO authenticated USING (true);


-- ============================================================================
-- 16. SOURCE: supabase/migrations/20260105_tickets_requester.sql
-- ============================================================================
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS requester_id UUID REFERENCES public.profiles(id);
UPDATE public.tickets SET requester_id = created_by WHERE requester_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_tickets_requester ON public.tickets(requester_id);


-- ============================================================================
-- 17. SOURCE: supabase/migrations/20260107_text_to_sql_function.sql
-- ============================================================================
CREATE OR REPLACE FUNCTION public.execute_readonly_sql(query_text TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    result JSON;
BEGIN
    IF NOT (UPPER(TRIM(query_text)) LIKE 'SELECT%') THEN
        RAISE EXCEPTION 'Only SELECT queries are allowed';
    END IF;

    IF UPPER(query_text) ~ '.*(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE).*' THEN
        RAISE EXCEPTION 'Dangerous SQL keyword detected';
    END IF;

    EXECUTE format('SELECT json_agg(t) FROM (%s) t', query_text) INTO result;

    RETURN COALESCE(result, '[]'::json);
EXCEPTION
    WHEN OTHERS THEN
        RAISE EXCEPTION 'SQL Error: %', SQLERRM;
END;
$$;

GRANT EXECUTE ON FUNCTION public.execute_readonly_sql(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_readonly_sql(TEXT) TO service_role;


-- ============================================================================
-- 18. SOURCE: supabase/migrations/20260810_server_room_logs.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.server_room_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    visitor_name VARCHAR(255) NOT NULL,
    visitor_type VARCHAR(50) NOT NULL DEFAULT 'internal_it',
    company_or_unit VARCHAR(255),
    purpose TEXT NOT NULL,
    temperature NUMERIC(4, 1),
    check_in_time TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    check_out_time TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.server_room_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for all" ON public.server_room_logs;
CREATE POLICY "Enable read access for all" ON public.server_room_logs
    FOR SELECT USING (true);

DROP POLICY IF EXISTS "Enable insert for all (public check-in)" ON public.server_room_logs;
CREATE POLICY "Enable insert for all (public check-in)" ON public.server_room_logs
    FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Enable update for all (public check-out)" ON public.server_room_logs;
CREATE POLICY "Enable update for all (public check-out)" ON public.server_room_logs
    FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Enable delete for authenticated staff" ON public.server_room_logs;
CREATE POLICY "Enable delete for authenticated staff" ON public.server_room_logs
    FOR DELETE TO authenticated USING (true);


-- ============================================================================
-- 19. SOURCE: supabase/migrations/20260810_sop_documents.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sop_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    document_number VARCHAR(100),
    category VARCHAR(100) NOT NULL DEFAULT 'Umum',
    description TEXT,
    file_url TEXT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size BIGINT DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'published',
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.sop_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for all authenticated users" ON public.sop_documents;
CREATE POLICY "Enable read access for all authenticated users" ON public.sop_documents
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Enable insert for admin and staff_it" ON public.sop_documents;
CREATE POLICY "Enable insert for admin and staff_it" ON public.sop_documents
    FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Enable update for admin and staff_it" ON public.sop_documents;
CREATE POLICY "Enable update for admin and staff_it" ON public.sop_documents
    FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "Enable delete for admin and staff_it" ON public.sop_documents;
CREATE POLICY "Enable delete for admin and staff_it" ON public.sop_documents
    FOR DELETE TO authenticated USING (true);

INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public Access to SOP Files" ON storage.objects;
CREATE POLICY "Public Access to SOP Files" ON storage.objects
    FOR SELECT TO public USING (bucket_id = 'documents');

DROP POLICY IF EXISTS "Authenticated Upload to SOP Files" ON storage.objects;
CREATE POLICY "Authenticated Upload to SOP Files" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'documents');

DROP POLICY IF EXISTS "Authenticated Update to SOP Files" ON storage.objects;
CREATE POLICY "Authenticated Update to SOP Files" ON storage.objects
    FOR UPDATE TO authenticated USING (bucket_id = 'documents');

DROP POLICY IF EXISTS "Authenticated Delete to SOP Files" ON storage.objects;
CREATE POLICY "Authenticated Delete to SOP Files" ON storage.objects
    FOR DELETE TO authenticated USING (bucket_id = 'documents');


-- ============================================================================
-- 20. SOURCE: supabase/migrations/20260909_knowledge_base.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.knowledge_base_articles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    slug VARCHAR(255),
    category VARCHAR(100) NOT NULL DEFAULT 'Umum',
    content TEXT NOT NULL,
    summary TEXT,
    tags TEXT[] DEFAULT '{}',
    is_published BOOLEAN DEFAULT true,
    view_count INTEGER DEFAULT 0,
    helpful_count INTEGER DEFAULT 0,
    not_helpful_count INTEGER DEFAULT 0,
    source_ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.knowledge_base_articles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for all users" ON public.knowledge_base_articles;
CREATE POLICY "Enable read access for all users" ON public.knowledge_base_articles
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.knowledge_base_articles;
CREATE POLICY "Enable insert for authenticated users" ON public.knowledge_base_articles
    FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Enable update for authenticated users" ON public.knowledge_base_articles;
CREATE POLICY "Enable update for authenticated users" ON public.knowledge_base_articles
    FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "Enable delete for authenticated users" ON public.knowledge_base_articles;
CREATE POLICY "Enable delete for authenticated users" ON public.knowledge_base_articles
    FOR DELETE TO authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.ai_deflection_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    user_query TEXT NOT NULL,
    ai_response TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    suggested_article_ids UUID[] DEFAULT '{}',
    created_ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.ai_deflection_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for authenticated users" ON public.ai_deflection_logs;
CREATE POLICY "Enable read access for authenticated users" ON public.ai_deflection_logs
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Enable insert for authenticated users" ON public.ai_deflection_logs;
CREATE POLICY "Enable insert for authenticated users" ON public.ai_deflection_logs
    FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Enable update for authenticated users" ON public.ai_deflection_logs;
CREATE POLICY "Enable update for authenticated users" ON public.ai_deflection_logs
    FOR UPDATE TO authenticated USING (true);


-- ============================================================================
-- 21. SOURCE: supabase/migrations/20260909_user_custom_voices.sql
-- ============================================================================
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS voice_sample_url TEXT,
    ADD COLUMN IF NOT EXISTS voice_sample_name TEXT,
    ADD COLUMN IF NOT EXISTS voice_model_provider TEXT DEFAULT 'huggingface',
    ADD COLUMN IF NOT EXISTS elevenlabs_voice_id TEXT;

INSERT INTO storage.buckets (id, name, public)
VALUES ('voice-samples', 'voice-samples', true)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Public Access Voice Samples' AND tablename = 'objects'
    ) THEN
        CREATE POLICY "Public Access Voice Samples" ON storage.objects
            FOR SELECT TO public USING (bucket_id = 'voice-samples');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE policyname = 'Authenticated Upload Voice Samples' AND tablename = 'objects'
    ) THEN
        CREATE POLICY "Authenticated Upload Voice Samples" ON storage.objects
            FOR INSERT TO authenticated WITH CHECK (bucket_id = 'voice-samples');
    END IF;
END $$;


-- ============================================================================
-- 22. SOURCE: supabase/migrations/20260919_fix_atk_items_fk_cascade.sql
-- ============================================================================
ALTER TABLE public.atk_request_items
    DROP CONSTRAINT IF EXISTS atk_request_items_item_id_fkey;
ALTER TABLE public.atk_request_items
    ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE public.atk_request_items
    ADD CONSTRAINT atk_request_items_item_id_fkey
    FOREIGN KEY (item_id) REFERENCES public.atk_items(id) ON DELETE SET NULL;

ALTER TABLE public.atk_purchase_items
    DROP CONSTRAINT IF EXISTS atk_purchase_items_item_id_fkey;
ALTER TABLE public.atk_purchase_items
    ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE public.atk_purchase_items
    ADD CONSTRAINT atk_purchase_items_item_id_fkey
    FOREIGN KEY (item_id) REFERENCES public.atk_items(id) ON DELETE SET NULL;

ALTER TABLE public.stock_opname_items
    DROP CONSTRAINT IF EXISTS stock_opname_items_item_id_fkey;
ALTER TABLE public.stock_opname_items
    ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE public.stock_opname_items
    ADD CONSTRAINT stock_opname_items_item_id_fkey
    FOREIGN KEY (item_id) REFERENCES public.atk_items(id) ON DELETE SET NULL;

ALTER TABLE public.ticket_parts
    DROP CONSTRAINT IF EXISTS ticket_parts_item_id_fkey;
ALTER TABLE public.ticket_parts
    ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE public.ticket_parts
    ADD CONSTRAINT ticket_parts_item_id_fkey
    FOREIGN KEY (item_id) REFERENCES public.atk_items(id) ON DELETE SET NULL;


-- ============================================================================
-- 23. SOURCE: supabase/migrations/20261121_report_inventory.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.report_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    color TEXT NOT NULL DEFAULT 'blue',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

INSERT INTO public.report_categories (name, description, color) VALUES
    ('Laporan Bulanan IT', 'Laporan rutin bulanan unit IT', 'blue'),
    ('Laporan Aset', 'Laporan terkait inventaris aset IT', 'green'),
    ('Laporan Insiden', 'Laporan insiden & gangguan sistem', 'red'),
    ('Laporan Pemeliharaan', 'Laporan pemeliharaan berkala', 'orange'),
    ('Laporan Keuangan IT', 'Laporan anggaran & pengeluaran IT', 'purple'),
    ('Laporan Helpdesk', 'Rekapitulasi tiket helpdesk', 'cyan'),
    ('Laporan Umum', 'Laporan lainnya', 'gray')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    report_number TEXT,
    category_id UUID REFERENCES public.report_categories(id) ON DELETE SET NULL,
    description TEXT,
    period_type TEXT NOT NULL DEFAULT 'monthly'
        CHECK (period_type IN ('daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'yearly', 'incidental')),
    period_start DATE,
    period_end DATE,
    deadline DATE NOT NULL,
    submitted_at TIMESTAMP WITH TIME ZONE,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    approved_at TIMESTAMP WITH TIME ZONE,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'draft', 'submitted', 'review', 'revision', 'approved', 'rejected', 'overdue')),
    priority TEXT NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    file_url TEXT,
    file_name TEXT,
    file_size BIGINT DEFAULT 0,
    file_type TEXT,
    reviewer_notes TEXT,
    revision_notes TEXT,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_deadline ON public.reports(deadline);
CREATE INDEX IF NOT EXISTS idx_reports_assigned_to ON public.reports(assigned_to);
CREATE INDEX IF NOT EXISTS idx_reports_category_id ON public.reports(category_id);
CREATE INDEX IF NOT EXISTS idx_reports_period_type ON public.reports(period_type);
CREATE INDEX IF NOT EXISTS idx_reports_created_by ON public.reports(created_by);

CREATE TABLE IF NOT EXISTS public.report_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
    action TEXT NOT NULL
        CHECK (action IN (
            'created',
            'updated',
            'submitted',
            'reviewed',
            'approved',
            'rejected',
            'revision_requested',
            'deleted',
            'file_uploaded',
            'file_replaced'
        )),
    performed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    notes TEXT,
    changes JSONB,
    ip_address TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_report_logs_report_id ON public.report_logs(report_id);
CREATE INDEX IF NOT EXISTS idx_report_logs_performed_by ON public.report_logs(performed_by);
CREATE INDEX IF NOT EXISTS idx_report_logs_action ON public.report_logs(action);
CREATE INDEX IF NOT EXISTS idx_report_logs_created_at ON public.report_logs(created_at DESC);

ALTER TABLE public.report_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "report_categories_select" ON public.report_categories;
CREATE POLICY "report_categories_select" ON public.report_categories
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "report_categories_manage" ON public.report_categories;
CREATE POLICY "report_categories_manage" ON public.report_categories
    FOR ALL TO authenticated USING (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role IN ('admin', 'manager_it')
        )
    )
    WITH CHECK (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role IN ('admin', 'manager_it')
        )
    );

DROP POLICY IF EXISTS "reports_select" ON public.reports;
CREATE POLICY "reports_select" ON public.reports
    FOR SELECT TO authenticated USING (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

DROP POLICY IF EXISTS "reports_insert" ON public.reports;
CREATE POLICY "reports_insert" ON public.reports
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

DROP POLICY IF EXISTS "reports_update" ON public.reports;
CREATE POLICY "reports_update" ON public.reports
    FOR UPDATE TO authenticated USING (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

DROP POLICY IF EXISTS "reports_delete" ON public.reports;
CREATE POLICY "reports_delete" ON public.reports
    FOR DELETE TO authenticated USING (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role IN ('admin', 'manager_it')
        )
    );

DROP POLICY IF EXISTS "report_logs_select" ON public.report_logs;
CREATE POLICY "report_logs_select" ON public.report_logs
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "report_logs_insert" ON public.report_logs;
CREATE POLICY "report_logs_insert" ON public.report_logs
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

INSERT INTO storage.buckets (id, name, public)
VALUES ('reports', 'reports', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "reports_storage_select" ON storage.objects;
CREATE POLICY "reports_storage_select" ON storage.objects
    FOR SELECT TO public USING (bucket_id = 'reports');

DROP POLICY IF EXISTS "reports_storage_insert" ON storage.objects;
CREATE POLICY "reports_storage_insert" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'reports');

DROP POLICY IF EXISTS "reports_storage_update" ON storage.objects;
CREATE POLICY "reports_storage_update" ON storage.objects
    FOR UPDATE TO authenticated USING (bucket_id = 'reports');

DROP POLICY IF EXISTS "reports_storage_delete" ON storage.objects;
CREATE POLICY "reports_storage_delete" ON storage.objects
    FOR DELETE TO authenticated USING (bucket_id = 'reports');

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'reports'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.reports;
        END IF;
    END IF;
END $$;


-- ============================================================================
-- 24. SOURCE: supabase/migrations/20261123_report_wa_reminders.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.report_reminder_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
    reminder_type TEXT NOT NULL
        CHECK (reminder_type IN ('h_minus_7', 'h_minus_3', 'overdue', 'manual')),
    deadline_snapshot DATE NOT NULL,
    sent_date DATE NOT NULL DEFAULT CURRENT_DATE,
    recipient_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    recipient_phone TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'sent'
        CHECK (status IN ('sent', 'failed')),
    provider_response TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_report_reminder_logs_report_id
    ON public.report_reminder_logs(report_id);

CREATE INDEX IF NOT EXISTS idx_report_reminder_logs_lookup
    ON public.report_reminder_logs(report_id, reminder_type, deadline_snapshot, sent_date);

ALTER TABLE public.report_reminder_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "report_reminder_logs_select" ON public.report_reminder_logs;
CREATE POLICY "report_reminder_logs_select" ON public.report_reminder_logs
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "report_reminder_logs_insert" ON public.report_reminder_logs;
CREATE POLICY "report_reminder_logs_insert" ON public.report_reminder_logs
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role IN ('admin', 'manager_it')
        )
    );


-- ============================================================================
-- 25. SOURCE: supabase/migrations/20261123_report_multi_attachments.sql
-- ============================================================================
ALTER TABLE public.reports
    ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb NOT NULL;

UPDATE public.reports
SET attachments = jsonb_build_array(
    jsonb_build_object(
        'url', file_url,
        'name', COALESCE(file_name, 'Lampiran'),
        'size', COALESCE(file_size, 0),
        'type', file_type,
        'uploaded_at', updated_at
    )
)
WHERE file_url IS NOT NULL
  AND file_url <> ''
  AND (attachments IS NULL OR jsonb_array_length(attachments) = 0);


-- ============================================================================
-- 26. SOURCE: supabase/migrations/20261127_report_schedules.sql
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.report_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title_template TEXT NOT NULL,
    report_number_prefix TEXT,
    category_id UUID REFERENCES public.report_categories(id) ON DELETE SET NULL,
    description TEXT,
    priority TEXT NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    frequency TEXT NOT NULL DEFAULT 'monthly'
        CHECK (frequency IN ('monthly', 'quarterly', 'semiannual', 'yearly')),
    deadline_rule TEXT NOT NULL DEFAULT 'fixed_day'
        CHECK (deadline_rule IN ('fixed_day', 'end_of_period', 'next_month_day')),
    deadline_day INTEGER NOT NULL DEFAULT 25
        CHECK (deadline_day >= 1 AND deadline_day <= 31),
    deadline_month INTEGER DEFAULT 12
        CHECK (deadline_month IS NULL OR (deadline_month >= 1 AND deadline_month <= 12)),
    generate_days_before INTEGER NOT NULL DEFAULT 28
        CHECK (generate_days_before >= 0 AND generate_days_before <= 365),
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_generated_period TEXT,
    last_generated_at TIMESTAMP WITH TIME ZONE,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_report_schedules_is_active ON public.report_schedules(is_active);
CREATE INDEX IF NOT EXISTS idx_report_schedules_frequency ON public.report_schedules(frequency);
CREATE INDEX IF NOT EXISTS idx_report_schedules_assigned_to ON public.report_schedules(assigned_to);

ALTER TABLE public.reports
    ADD COLUMN IF NOT EXISTS schedule_id UUID REFERENCES public.report_schedules(id) ON DELETE SET NULL;

ALTER TABLE public.reports
    ADD COLUMN IF NOT EXISTS period_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_schedule_period_unique
    ON public.reports(schedule_id, period_key)
    WHERE schedule_id IS NOT NULL AND period_key IS NOT NULL;

ALTER TABLE public.report_schedules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "report_schedules_select" ON public.report_schedules;
CREATE POLICY "report_schedules_select" ON public.report_schedules
    FOR SELECT TO authenticated USING (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

DROP POLICY IF EXISTS "report_schedules_insert" ON public.report_schedules;
CREATE POLICY "report_schedules_insert" ON public.report_schedules
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

DROP POLICY IF EXISTS "report_schedules_update" ON public.report_schedules;
CREATE POLICY "report_schedules_update" ON public.report_schedules
    FOR UPDATE TO authenticated USING (
        auth.uid() IN (SELECT id FROM public.profiles)
    );

DROP POLICY IF EXISTS "report_schedules_delete" ON public.report_schedules;
CREATE POLICY "report_schedules_delete" ON public.report_schedules
    FOR DELETE TO authenticated USING (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role IN ('admin', 'manager_it')
        )
    );


-- ============================================================================
-- 27. SOURCE: supabase/migrations/20261127_report_schedules_semiannual_and_lead_days.sql
-- ============================================================================
ALTER TABLE public.report_schedules
    DROP CONSTRAINT IF EXISTS report_schedules_frequency_check;

ALTER TABLE public.report_schedules
    ADD CONSTRAINT report_schedules_frequency_check
    CHECK (frequency IN ('monthly', 'quarterly', 'semiannual', 'yearly'));

ALTER TABLE public.report_schedules
    DROP CONSTRAINT IF EXISTS report_schedules_generate_days_before_check;

ALTER TABLE public.report_schedules
    ADD CONSTRAINT report_schedules_generate_days_before_check
    CHECK (generate_days_before >= 0 AND generate_days_before <= 365);

ALTER TABLE public.report_schedules
    ALTER COLUMN generate_days_before SET DEFAULT 28;

ALTER TABLE public.reports
    DROP CONSTRAINT IF EXISTS reports_period_type_check;

ALTER TABLE public.reports
    ADD CONSTRAINT reports_period_type_check
    CHECK (period_type IN ('daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'yearly', 'incidental'));

UPDATE public.report_schedules SET generate_days_before = 28  WHERE frequency = 'monthly'    AND generate_days_before IS DISTINCT FROM 28;
UPDATE public.report_schedules SET generate_days_before = 84  WHERE frequency = 'quarterly'  AND generate_days_before IS DISTINCT FROM 84;
UPDATE public.report_schedules SET generate_days_before = 168 WHERE frequency = 'semiannual' AND generate_days_before IS DISTINCT FROM 168;
UPDATE public.report_schedules SET generate_days_before = 336 WHERE frequency = 'yearly'     AND generate_days_before IS DISTINCT FROM 336;
