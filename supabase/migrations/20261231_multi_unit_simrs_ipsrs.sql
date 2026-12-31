-- Multi-Unit Architecture: Separate SIMRS (IT) & IPSRS operational data using unit_scope

-- 1. Profiles: allow staff_ipsrs & manager_ipsrs roles and optional default unit_scope
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS unit_scope TEXT CHECK (unit_scope IN ('simrs', 'ipsrs'));

DO $$
DECLARE
    c_name TEXT;
BEGIN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%';

    IF c_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', c_name);
    END IF;
END $$;

ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('admin', 'user', 'staff_it', 'manager_it', 'staff_ipsrs', 'manager_ipsrs'));

-- 2. Dynamic Ticket Categories table per unit_scope
CREATE TABLE IF NOT EXISTS public.ticket_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    unit_scope TEXT NOT NULL CHECK (unit_scope IN ('simrs', 'ipsrs')),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT 'blue',
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (unit_scope, slug)
);

CREATE INDEX IF NOT EXISTS idx_ticket_categories_unit_scope
    ON public.ticket_categories(unit_scope, is_active, sort_order);

ALTER TABLE public.ticket_categories ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'ticket_categories' AND policyname = 'ticket_categories_select_auth'
    ) THEN
        CREATE POLICY ticket_categories_select_auth
            ON public.ticket_categories FOR SELECT TO authenticated USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'ticket_categories' AND policyname = 'ticket_categories_manage_staff'
    ) THEN
        CREATE POLICY ticket_categories_manage_staff
            ON public.ticket_categories FOR ALL TO authenticated
            USING (
                EXISTS (
                    SELECT 1 FROM public.profiles p
                    WHERE p.id = auth.uid() AND p.role IN ('admin', 'manager_it', 'manager_ipsrs')
                )
            );
    END IF;
END $$;

-- Seed default categories for SIMRS & IPSRS
INSERT INTO public.ticket_categories (unit_scope, slug, name, color, sort_order) VALUES
    ('simrs', 'hardware', 'Hardware', 'blue', 1),
    ('simrs', 'software', 'Software', 'purple', 2),
    ('simrs', 'network', 'Network', 'green', 3),
    ('simrs', 'data', 'Data', 'amber', 4),
    ('ipsrs', 'listrik', 'Kelistrikan & Panel', 'amber', 1),
    ('ipsrs', 'hvac', 'AC & Tata Udara (HVAC)', 'blue', 2),
    ('ipsrs', 'plumbing', 'Plumbing & Air Bersih', 'cyan', 3),
    ('ipsrs', 'sipil', 'Bangunan & Sipil', 'slate', 4),
    ('ipsrs', 'gas_medis', 'Gas Medis & Utilitas', 'red', 5),
    ('ipsrs', 'sarana_lain', 'Sarana Lainnya', 'green', 6)
ON CONFLICT (unit_scope, slug) DO NOTHING;

-- Drop hardcoded CHECK constraint on tickets.category so dynamic categories work
DO $$
DECLARE
    c_name TEXT;
BEGIN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'public.tickets'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%category%';

    IF c_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.tickets DROP CONSTRAINT %I', c_name);
    END IF;
END $$;

-- 3. Add unit_scope column & indexes to all unit-isolated operational tables
DO $$
DECLARE
    t TEXT;
    tables TEXT[] := ARRAY[
        'tickets',
        'ai_deflection_logs',
        'assets',
        'asset_categories',
        'asset_maintenance',
        'asset_distributions',
        'asset_borrowings',
        'atk_items',
        'atk_requests',
        'atk_purchase_requests',
        'atk_stock_history',
        'stock_opname_sessions',
        'atk_predictions',
        'atk_item_analytics',
        'atk_reorder_recommendations',
        'sop_documents',
        'knowledge_base_articles',
        'reports',
        'report_categories',
        'report_schedules'
    ];
BEGIN
    FOREACH t IN ARRAY tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = t
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS unit_scope TEXT NOT NULL DEFAULT ''simrs'' CHECK (unit_scope IN (''simrs'', ''ipsrs''))',
                t
            );
            EXECUTE format(
                'CREATE INDEX IF NOT EXISTS %I ON public.%I(unit_scope)',
                'idx_' || t || '_unit_scope',
                t
            );
        END IF;
    END LOOP;
END $$;
