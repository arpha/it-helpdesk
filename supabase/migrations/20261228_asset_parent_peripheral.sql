-- Add self-referencing parent_asset_id and connection_note for CPU/Workstation -> Peripheral hierarchy
ALTER TABLE public.assets
    ADD COLUMN IF NOT EXISTS parent_asset_id UUID REFERENCES public.assets(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS connection_note TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'assets_parent_not_self'
          AND conrelid = 'public.assets'::regclass
    ) THEN
        ALTER TABLE public.assets
            ADD CONSTRAINT assets_parent_not_self CHECK (parent_asset_id IS DISTINCT FROM id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_assets_parent_asset_id
    ON public.assets(parent_asset_id);
