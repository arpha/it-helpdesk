-- Allow staff_ipsrs & manager_ipsrs to view/update tickets (scoped to ipsrs) and manage ticket_parts & reports

-- 1. Tickets RLS
DROP POLICY IF EXISTS "Staff can view all tickets" ON public.tickets;
CREATE POLICY "Staff can view all tickets" ON public.tickets
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
            AND (
                p.role::text = 'admin'
                OR (p.role::text IN ('staff_it', 'manager_it') AND tickets.unit_scope = 'simrs')
                OR (p.role::text IN ('staff_ipsrs', 'manager_ipsrs') AND tickets.unit_scope = 'ipsrs')
            )
        )
    );

DROP POLICY IF EXISTS "Staff can update tickets" ON public.tickets;
CREATE POLICY "Staff can update tickets" ON public.tickets
    FOR UPDATE USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
            AND (
                p.role::text = 'admin'
                OR (p.role::text IN ('staff_it', 'manager_it') AND tickets.unit_scope = 'simrs')
                OR (p.role::text IN ('staff_ipsrs', 'manager_ipsrs') AND tickets.unit_scope = 'ipsrs')
            )
        )
    );

DROP POLICY IF EXISTS "Staff can manage ticket parts" ON public.ticket_parts;
CREATE POLICY "Staff can manage ticket parts" ON public.ticket_parts
    FOR ALL USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
            AND p.role::text IN ('admin', 'staff_it', 'manager_it', 'staff_ipsrs', 'manager_ipsrs')
        )
    );

-- 2. Shared Inventaris Laporan RLS (allow manager_ipsrs alongside admin & manager_it)
DROP POLICY IF EXISTS "report_categories_manage" ON public.report_categories;
CREATE POLICY "report_categories_manage" ON public.report_categories
    FOR ALL TO authenticated USING (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role::text IN ('admin', 'manager_it', 'manager_ipsrs')
        )
    );

DROP POLICY IF EXISTS "reports_delete" ON public.reports;
CREATE POLICY "reports_delete" ON public.reports
    FOR DELETE TO authenticated USING (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role::text IN ('admin', 'manager_it', 'manager_ipsrs')
        )
    );

DROP POLICY IF EXISTS "report_reminder_logs_insert" ON public.report_reminder_logs;
CREATE POLICY "report_reminder_logs_insert" ON public.report_reminder_logs
    FOR INSERT TO authenticated WITH CHECK (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role::text IN ('admin', 'manager_it', 'manager_ipsrs')
        )
    );

DROP POLICY IF EXISTS "report_schedules_delete" ON public.report_schedules;
CREATE POLICY "report_schedules_delete" ON public.report_schedules
    FOR DELETE TO authenticated USING (
        auth.uid() IN (
            SELECT id FROM public.profiles WHERE role::text IN ('admin', 'manager_it', 'manager_ipsrs')
        )
    );
