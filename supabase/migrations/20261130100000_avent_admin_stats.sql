-- Tableau de bord admin du calendrier de l'Avent : lecture des données de jeu
-- par les rôles admin et secretaire. Données anonymes (pseudos uniquement, RGPD).

CREATE POLICY "avent_players_admin_select"
  ON public.avent_players FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'secretaire'))
  );

CREATE POLICY "avent_progress_admin_select"
  ON public.avent_progress FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role IN ('admin', 'secretaire'))
  );
