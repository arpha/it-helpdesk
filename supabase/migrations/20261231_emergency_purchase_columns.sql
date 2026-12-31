-- Add emergency purchase tracking columns to atk_purchase_requests
ALTER TABLE public.atk_purchase_requests
    ADD COLUMN IF NOT EXISTS is_emergency BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS ticket_id UUID REFERENCES public.tickets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_atk_purchase_requests_emergency
    ON public.atk_purchase_requests(unit_scope, is_emergency)
    WHERE is_emergency = true;

CREATE INDEX IF NOT EXISTS idx_atk_purchase_requests_ticket_id
    ON public.atk_purchase_requests(ticket_id)
    WHERE ticket_id IS NOT NULL;
