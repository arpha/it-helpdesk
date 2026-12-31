-- Add Berita Acara (BA) & requester signature columns to public.tickets
ALTER TABLE public.tickets
    ADD COLUMN IF NOT EXISTS ba_number TEXT,
    ADD COLUMN IF NOT EXISTS requester_signed_name TEXT,
    ADD COLUMN IF NOT EXISTS requester_signature_url TEXT,
    ADD COLUMN IF NOT EXISTS requester_signed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ba_sign_token_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_tickets_ba_sign_token_hash
    ON public.tickets(ba_sign_token_hash)
    WHERE ba_sign_token_hash IS NOT NULL;
