-- Vendors (Third-Party Partners) & Asset Rental / Vendor Maintenance Tracking

CREATE TABLE IF NOT EXISTS public.vendors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    unit_scope TEXT NOT NULL DEFAULT 'ipsrs' CHECK (unit_scope IN ('simrs', 'ipsrs')),
    name TEXT NOT NULL,
    pic_name TEXT,
    phone TEXT,
    service_pin TEXT NOT NULL DEFAULT '1234',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendors_unit_scope ON public.vendors(unit_scope, is_active);

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendors' AND policyname = 'vendors_select_auth'
    ) THEN
        CREATE POLICY vendors_select_auth ON public.vendors FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendors' AND policyname = 'vendors_manage_auth'
    ) THEN
        CREATE POLICY vendors_manage_auth ON public.vendors FOR ALL TO authenticated USING (true);
    END IF;
END $$;

-- Link assets (especially rented/leased assets) to vendor and contract dates
ALTER TABLE public.assets
    ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES public.vendors(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS lease_start_date DATE,
    ADD COLUMN IF NOT EXISTS lease_end_date DATE,
    ADD COLUMN IF NOT EXISTS monthly_lease_cost DECIMAL(15,2) DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_assets_vendor_id ON public.assets(vendor_id) WHERE vendor_id IS NOT NULL;

-- Extend asset_maintenance for third-party vendor service reports, Google Drive photos, & verification
ALTER TABLE public.asset_maintenance
    ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES public.vendors(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS executor_type TEXT NOT NULL DEFAULT 'internal' CHECK (executor_type IN ('internal', 'vendor')),
    ADD COLUMN IF NOT EXISTS vendor_technician_name TEXT,
    ADD COLUMN IF NOT EXISTS before_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS before_photo_drive_id TEXT,
    ADD COLUMN IF NOT EXISTS after_photo_url TEXT,
    ADD COLUMN IF NOT EXISTS after_photo_drive_id TEXT,
    ADD COLUMN IF NOT EXISTS vendor_signature_url TEXT,
    ADD COLUMN IF NOT EXISTS work_order_number TEXT,
    ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending_verification', 'verified', 'rejected')),
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verification_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_asset_maintenance_verification
    ON public.asset_maintenance(verification_status, executor_type);
