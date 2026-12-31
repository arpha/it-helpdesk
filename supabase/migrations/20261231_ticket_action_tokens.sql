-- One-time magic completion tokens for WhatsApp #mangga workflow (48h expiry)
CREATE TABLE IF NOT EXISTS public.ticket_action_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash TEXT UNIQUE NOT NULL,
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    technician_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_action_tokens_hash
    ON public.ticket_action_tokens(token_hash);

CREATE INDEX IF NOT EXISTS idx_ticket_action_tokens_ticket
    ON public.ticket_action_tokens(ticket_id);

ALTER TABLE public.ticket_action_tokens ENABLE ROW LEVEL SECURITY;
