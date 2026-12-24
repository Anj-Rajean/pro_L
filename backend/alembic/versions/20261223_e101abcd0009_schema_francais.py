"""Noms français des tables et colonnes, sans réécriture des données."""

from alembic import op

revision = "e101abcd0009"
down_revision = "e101abcd0008"
branch_labels = None
depends_on = None

# Dictionnaire figé pour que la migration reste indépendante des modèles futurs.
COLUMNS = {
    "acceptance_source": "source_acceptation",
    "accepted_at": "date_acceptation",
    "accepted_user_id": "id_utilisateur_accepteur",
    "active": "actif",
    "actor_id": "id_acteur",
    "actual": "reel",
    "actual_end_date": "date_fin_reelle",
    "actual_start_date": "date_debut_reelle",
    "address": "adresse",
    "algorithm": "algorithme",
    "amount": "montant",
    "amount_ht": "montant_ht",
    "annex": "annexe",
    "anonymized_at": "date_anonymisation",
    "applied_at": "date_application",
    "applied_by_id": "id_applicateur",
    "archive_reason": "motif_archivage",
    "assigned_at": "date_affectation",
    "attempts": "tentatives",
    "author_id": "id_auteur",
    "automatic_publication": "publication_automatique",
    "availability": "disponibilite",
    "availability_note": "note_disponibilite",
    "avatar_key": "cle_avatar",
    "baseline_days": "duree_reference_jours",
    "baseline_end": "fin_reference",
    "baseline_end_date": "date_fin_reference",
    "baseline_start": "debut_reference",
    "bio": "biographie",
    "body": "corps",
    "browser": "navigateur",
    "cancel_reason": "motif_annulation",
    "cancellation_reason": "motif_annulation",
    "cancelled_at": "date_annulation",
    "capacity": "capacite",
    "caption": "legende",
    "category": "categorie",
    "change_summary": "resume_modifications",
    "city": "ville",
    "client_comment": "commentaire_client",
    "client_id": "id_client",
    "closed_at": "date_cloture",
    "code_hash": "empreinte_code",
    "compatibility": "compatibilite",
    "constraints": "contraintes",
    "construction_type": "type_construction",
    "consumed_at": "date_consommation",
    "content": "contenu",
    "content_hash": "empreinte_contenu",
    "context": "contexte",
    "cost": "cout",
    "created_at": "date_creation",
    "created_by": "cree_par",
    "created_by_id": "id_createur",
    "decided_at": "date_decision",
    "default_tax_rate": "taux_taxe_par_defaut",
    "deleted_at": "date_suppression",
    "demand_updates": "mises_a_jour_demandes",
    "depends_on_id": "id_tache_precedente",
    "deposit_kind": "type_acompte",
    "deposit_value": "valeur_acompte",
    "desired_start": "debut_souhaite",
    "device": "appareil",
    "discount_kind": "type_remise",
    "discount_value": "valeur_remise",
    "document_id": "id_document",
    "document_type": "type_document",
    "document_version_id": "id_version_document",
    "duration_days": "duree_jours",
    "duration_months": "duree_mois",
    "effective_at": "date_entree_en_vigueur",
    "email": "courriel",
    "email_verified_at": "date_verification_courriel",
    "enabled_at": "date_activation",
    "end_date": "date_fin",
    "engineer_id": "id_ingenieur",
    "expires_at": "date_expiration",
    "feasible": "realisable",
    "file_key": "cle_fichier",
    "financials": "donnees_financieres",
    "fingerprint": "empreinte",
    "finish_level": "niveau_finition",
    "first_name": "prenom",
    "from_status": "statut_initial",
    "handover": "reception",
    "house_model": "modele_maison",
    "intervention_region": "region_intervention",
    "invitation_hours": "duree_invitation_heures",
    "invited_by_id": "id_auteur_invitation",
    "ip_address": "adresse_ip",
    "is_granted": "est_accorde",
    "is_system": "est_systeme",
    "key": "cle",
    "kind": "type",
    "label": "libelle",
    "land_area": "superficie_terrain",
    "language": "langue",
    "last_activity_at": "date_derniere_activite",
    "last_login_at": "date_derniere_connexion",
    "last_name": "nom",
    "last_seen_at": "date_derniere_presence",
    "last_used_at": "date_derniere_utilisation",
    "last_used_step": "dernier_pas_utilise",
    "levels": "niveaux",
    "lockout_minutes": "duree_blocage_minutes",
    "lockout_threshold": "seuil_blocage",
    "matching_mode": "mode_mise_en_relation",
    "measured_quantity": "quantite_mesuree",
    "method": "methode",
    "metrics": "metriques",
    "mfa_required": "mfa_obligatoire",
    "model_version": "version_modele",
    "name": "nom",
    "notice_version_id": "id_version_notice",
    "notify_new_device": "notifier_nouvel_appareil",
    "number": "numero",
    "parameters": "parametres",
    "parent_id": "id_parent",
    "password_changed_at": "date_modification_mot_de_passe",
    "password_hash": "empreinte_mot_de_passe",
    "password_min_length": "longueur_minimale_mot_de_passe",
    "path": "chemin",
    "pending_created_at": "date_creation_secret_en_attente",
    "pending_secret_encrypted": "secret_en_attente_chiffre",
    "permission_id": "id_permission",
    "phone": "telephone",
    "planned": "prevu",
    "planned_end_date": "date_fin_prevue",
    "planned_quantity": "quantite_prevue",
    "planned_workers": "effectif_prevu",
    "postal_code": "code_postal",
    "prediction_code": "code_prediction",
    "prediction_id": "id_prediction",
    "previous_progress": "avancement_precedent",
    "previous_status": "statut_precedent",
    "priority": "priorite",
    "product_news": "actualites_produit",
    "professional_address": "adresse_professionnelle",
    "progress": "avancement",
    "project_id": "id_projet",
    "project_updates": "mises_a_jour_projets",
    "proposed_by": "propose_par",
    "proposed_end": "fin_proposee",
    "proposed_start": "debut_propose",
    "provider": "fournisseur",
    "proximity": "proximite",
    "publication_status": "statut_publication",
    "published_at": "date_publication",
    "purpose": "finalite",
    "quantity": "quantite",
    "quote_id": "id_devis",
    "quote_line_id": "id_ligne_devis",
    "quote_updates": "mises_a_jour_devis",
    "rate": "tarif",
    "ratings": "evaluations",
    "read_at": "date_lecture",
    "reason": "motif",
    "receipt": "justificatif",
    "reception_note": "note_reception",
    "reception_validated_at": "date_validation_reception",
    "recommendations": "recommandations",
    "registration_number": "numero_inscription",
    "reporter_id": "id_auteur_signalement",
    "request_id": "id_demande",
    "requested_ip": "adresse_ip_demande",
    "require_email_verification": "exiger_verification_courriel",
    "requires_acceptance": "acceptation_requise",
    "resolved_at": "date_resolution",
    "resources": "ressources",
    "responded_at": "date_reponse",
    "result": "resultat",
    "retained": "valeurs_retenues",
    "review_note": "note_examen",
    "review_state": "etat_examen",
    "reviewed_at": "date_examen",
    "reviewed_by_id": "id_examinateur",
    "revoked_at": "date_revocation",
    "revoked_reason": "motif_revocation",
    "role_id": "id_role",
    "roof_type": "type_toiture",
    "rooms": "pieces",
    "sample_count": "nombre_echantillons",
    "secret_encrypted": "secret_chiffre",
    "sent_at": "date_envoi",
    "service_id": "id_service",
    "session_id": "id_session",
    "simulation_id": "id_simulation",
    "site_access": "acces_chantier",
    "snapshot": "instantane",
    "soil_type": "type_sol",
    "specialization": "specialisation",
    "stage_id": "id_etape",
    "start_date": "date_debut",
    "status": "statut",
    "study_id": "id_etude",
    "subject": "sujet",
    "submitted_at": "date_soumission",
    "success": "succes",
    "target_id": "id_cible",
    "target_name": "nom_cible",
    "target_quantity": "quantite_cible",
    "target_type": "type_cible",
    "task_id": "id_tache",
    "tax_rate": "taux_taxe",
    "terms": "conditions",
    "terms_accepted_at": "date_acceptation_conditions",
    "title": "titre",
    "to_status": "statut_final",
    "token_hash": "empreinte_jeton",
    "topic": "theme",
    "trained_by_id": "id_auteur_entrainement",
    "trusted": "de_confiance",
    "unit": "unite",
    "unit_price": "prix_unitaire",
    "updated_at": "date_modification",
    "updated_by_id": "id_auteur_modification",
    "uploaded_by_id": "id_auteur_depot",
    "used_at": "date_utilisation",
    "used_quantity": "quantite_utilisee",
    "user_agent": "agent_utilisateur",
    "user_id": "id_utilisateur",
    "valid_until": "valide_jusqu_au",
    "validated": "valide",
    "validated_at": "date_validation",
    "value": "valeur",
    "verification_reason": "motif_verification",
    "verification_status": "statut_verification",
    "verified": "verifie",
    "verified_at": "date_verification",
    "verified_by": "verifie_par",
    "visit_completed_at": "date_visite_effectuee",
    "visit_date": "date_visite",
    "visit_planned_at": "date_visite_prevue",
    "work_kind": "type_travaux",
    "worker": "ouvrier",
    "workforce_capacity": "capacite_main_oeuvre",
    "workload": "charge_travail",
    "year": "annee",
    "years_experience": "annees_experience",
}

# Table cible et colonnes à renommer dans chaque table source.
TABLES = {
    "assignment_scenarios": (
        "scenarios_affectation",
        "author_id applied_by_id applied_at snapshot result created_at",
    ),
    "audit_logs": (
        "journaux_audit",
        "actor_id target_type target_id ip_address user_agent created_at",
    ),
    "client_profiles": ("profils_clients", "user_id address city postal_code"),
    "construction_requests": (
        "demandes_construction",
        "house_model matching_mode publication_status number client_id "
        "simulation_id title address city land_area desired_start status "
        "engineer_id assigned_at cancel_reason visit_planned_at "
        "visit_completed_at updated_at created_at levels rooms "
        "construction_type roof_type finish_level",
    ),
    "cost_references": ("references_couts", "category label unit value updated_at updated_by_id"),
    "email_verification_tokens": (
        "jetons_verification_courriel",
        "user_id email purpose token_hash expires_at used_at created_at",
    ),
    "engineer_profiles": (
        "profils_ingenieurs",
        "user_id specialization years_experience registration_number "
        "professional_address bio availability verification_status "
        "verification_reason submitted_at verified_at verified_by "
        "intervention_region capacity availability_note",
    ),
    "engineer_verification_events": (
        "evenements_verification_ingenieurs",
        "engineer_id actor_id status reason created_at",
    ),
    "handover_events": ("evenements_reception", "project_id actor_id created_at annex"),
    "known_devices": ("appareils_connus", "user_id fingerprint last_seen_at trusted created_at"),
    "labor_assignments": (
        "affectations_main_oeuvre",
        "task_id worker unit planned actual rate receipt updated_at created_at",
    ),
    "legal_document_versions": (
        "versions_documents_juridiques",
        "document_id language content change_summary content_hash status "
        "requires_acceptance effective_at published_at created_by "
        "created_at",
    ),
    "legal_documents": ("documents_juridiques", "title document_type updated_at created_at"),
    "login_attempts": (
        "tentatives_connexion",
        "email user_id ip_address user_agent success reason created_at",
    ),
    "matching_messages": (
        "messages_mise_en_relation",
        "request_id engineer_id author_id body created_at",
    ),
    "matching_settings": (
        "parametres_mise_en_relation",
        "invitation_hours automatic_publication proximity availability "
        "compatibility ratings workload",
    ),
    "materials": (
        "materiaux",
        "project_id task_id name unit planned_quantity used_quantity unit_price "
        "updated_at created_at",
    ),
    "mfa_challenges": (
        "defis_mfa",
        "user_id token_hash purpose expires_at attempts consumed_at ip_address "
        "user_agent created_at",
    ),
    "mfa_recovery_codes": ("codes_recuperation_mfa", "user_id code_hash used_at created_at"),
    "notification_preferences": (
        "preferences_notifications",
        "user_id demand_updates quote_updates project_updates product_news",
    ),
    "notifications": ("notifications", "user_id topic title body path created_at read_at"),
    "oauth_login_tickets": (
        "tickets_connexion_oauth",
        "user_id token_hash expires_at used_at created_at",
    ),
    "opportunity_favorites": ("opportunites_favorites", "request_id engineer_id created_at"),
    "opportunity_reports": (
        "signalements_opportunites",
        "request_id reporter_id reason resolved_at created_at",
    ),
    "password_reset_tokens": (
        "jetons_reinitialisation_mot_de_passe",
        "user_id token_hash expires_at used_at requested_ip created_at",
    ),
    "permissions": ("permissions", "category"),
    "planning_scenarios": (
        "scenarios_planification",
        "project_id author_id applied_by_id applied_at snapshot parameters result created_at",
    ),
    "prediction_models": (
        "modeles_prediction",
        "algorithm sample_count parameters metrics active trained_by_id created_at",
    ),
    "predictions": (
        "predictions",
        "kind simulation_id project_id method model_version cost duration_months "
        "resources status reviewed_by_id reviewed_at review_note updated_at "
        "created_at",
    ),
    "progress_updates": (
        "mises_a_jour_avancement",
        "measured_quantity validated verified task_id author_id "
        "previous_progress progress previous_status status created_at",
    ),
    "project_estimates": (
        "estimations_projet",
        "project_id task_id stage_id kind target_name parameters result "
        "context model_version status author_id applied_by_id applied_at "
        "retained updated_at created_at",
    ),
    "project_stages": ("etapes_projet", "work_kind project_id name progress updated_at created_at"),
    "projects": (
        "projets",
        "number request_id quote_id client_id engineer_id name status progress "
        "start_date planned_end_date workforce_capacity baseline_end_date "
        "actual_start_date actual_end_date handover reception_validated_at "
        "reception_note closed_at cancelled_at cancellation_reason updated_at "
        "created_at",
    ),
    "quote_amendments": (
        "avenants_devis",
        "quote_id engineer_id amount_ht proposed_end status responded_at created_at",
    ),
    "quote_lines": (
        "lignes_devis",
        "quote_id service_id discount_kind discount_value prediction_id "
        "prediction_code unit quantity unit_price amount",
    ),
    "quote_predictions": ("predictions_devis", "study_id engineer_id parameters result created_at"),
    "quote_settings": ("parametres_devis", "default_tax_rate"),
    "quotes": (
        "devis",
        "request_id engineer_id status review_state valid_until tax_rate discount_kind "
        "discount_value deposit_kind deposit_value financials proposed_start proposed_end "
        "client_comment sent_at responded_at terms updated_at created_at",
    ),
    "rate_limit_events": ("evenements_limitation_debit", "key created_at"),
    "reference_projects": (
        "projets_reference",
        "cost duration_months year project_id created_by_id created_at levels "
        "rooms construction_type roof_type finish_level",
    ),
    "refresh_tokens": ("jetons_renouvellement", "session_id token_hash used_at created_at"),
    "request_applications": (
        "candidatures_demandes",
        "request_id engineer_id status updated_at created_at",
    ),
    "request_assignments": (
        "affectations_demandes",
        "request_id engineer_id proposed_by status expires_at decided_at updated_at created_at",
    ),
    "request_events": (
        "evenements_demandes",
        "request_id actor_id from_status to_status created_at",
    ),
    "role_permissions": ("permissions_roles", "role_id permission_id"),
    "roles": ("roles", "name kind is_system mfa_required updated_at created_at"),
    "security_policy": (
        "politique_securite",
        "password_min_length lockout_threshold lockout_minutes "
        "require_email_verification notify_new_device updated_at created_at",
    ),
    "services": ("services", "category unit unit_price active updated_at created_at"),
    "simulations": (
        "simulations",
        "house_model user_id label created_at levels rooms construction_type "
        "roof_type finish_level",
    ),
    "task_dependencies": ("dependances_taches", "task_id depends_on_id"),
    "task_photos": ("photos_taches", "task_id file_key caption uploaded_by_id created_at"),
    "tasks": (
        "taches",
        "work_kind archive_reason quote_line_id baseline_days baseline_start baseline_end "
        "target_quantity unit measured_quantity validated_at project_id stage_id parent_id "
        "name start_date end_date duration_days planned_workers progress status priority "
        "updated_at created_at",
    ),
    "technical_studies": (
        "etudes_techniques",
        "request_id engineer_id visit_date soil_type site_access constraints "
        "recommendations feasible status validated_at updated_at created_at",
    ),
    "user_identities": (
        "identites_utilisateurs",
        "user_id provider subject last_used_at created_at",
    ),
    "user_invitations": (
        "invitations_utilisateurs",
        "email first_name last_name role_id token_hash invited_by_id expires_at "
        "accepted_at revoked_at accepted_user_id created_at",
    ),
    "user_legal_acceptances": (
        "acceptations_juridiques_utilisateurs",
        "user_id document_version_id accepted_at acceptance_source content_hash",
    ),
    "user_mfa": (
        "mfa_utilisateurs",
        "user_id secret_encrypted enabled_at pending_secret_encrypted "
        "pending_created_at last_used_step updated_at created_at",
    ),
    "user_privacy_preference_history": (
        "historique_preferences_confidentialite",
        "user_id purpose is_granted notice_version_id decided_at",
    ),
    "user_privacy_preferences": (
        "preferences_confidentialite",
        "user_id purpose is_granted notice_version_id updated_at",
    ),
    "user_sessions": (
        "sessions_utilisateurs",
        "user_id user_agent device browser ip_address last_activity_at expires_at "
        "revoked_at revoked_reason created_at",
    ),
    "users": (
        "utilisateurs",
        "email email_verified_at password_hash first_name last_name phone avatar_key "
        "role_id status terms_accepted_at last_login_at password_changed_at deleted_at "
        "anonymized_at updated_at created_at",
    ),
}

# Index et contraintes uniques nommés automatiquement par SQLAlchemy.
INDEXES = {
    "construction_requests": ["uq_construction_requests_number"],
    "email_verification_tokens": [
        "ix_email_verification_tokens_user_id",
        "uq_email_verification_tokens_token_hash",
    ],
    "labor_assignments": ["ix_labor_assignments_task_id"],
    "legal_documents": ["uq_legal_documents_code"],
    "matching_messages": ["ix_matching_messages_request_id"],
    "materials": ["ix_materials_project_id", "ix_materials_task_id"],
    "mfa_challenges": ["ix_mfa_challenges_user_id", "uq_mfa_challenges_token_hash"],
    "mfa_recovery_codes": ["ix_mfa_recovery_codes_user_id", "uq_mfa_recovery_codes_code_hash"],
    "oauth_login_tickets": ["ix_oauth_login_tickets_user_id", "uq_oauth_login_tickets_token_hash"],
    "opportunity_reports": ["uq_opportunity_reports_request_id"],
    "password_reset_tokens": [
        "ix_password_reset_tokens_user_id",
        "uq_password_reset_tokens_token_hash",
    ],
    "permissions": ["uq_permissions_code"],
    "planning_scenarios": ["ix_planning_scenarios_project_id"],
    "prediction_models": ["uq_prediction_models_version"],
    "predictions": ["ix_predictions_simulation_id"],
    "project_estimates": ["ix_project_estimates_project_id"],
    "project_stages": ["ix_project_stages_project_id"],
    "projects": ["uq_projects_number", "uq_projects_quote_id", "uq_projects_request_id"],
    "quote_amendments": ["ix_quote_amendments_quote_id"],
    "quote_lines": ["ix_quote_lines_quote_id"],
    "quote_predictions": ["ix_quote_predictions_study_id"],
    "quotes": ["ix_quotes_request_id"],
    "reference_projects": ["uq_reference_projects_project_id"],
    "refresh_tokens": ["ix_refresh_tokens_session_id", "uq_refresh_tokens_token_hash"],
    "request_applications": [
        "ix_request_applications_request_id",
        "uq_request_applications_request_id",
    ],
    "request_assignments": ["ix_request_assignments_request_id"],
    "request_events": ["ix_request_events_request_id"],
    "roles": ["uq_roles_code", "uq_roles_name"],
    "services": ["uq_services_designation"],
    "task_dependencies": ["ix_task_dependencies_depends_on_id"],
    "task_photos": ["ix_task_photos_task_id", "uq_task_photos_file_key"],
    "tasks": ["ix_tasks_parent_id", "ix_tasks_project_id"],
    "technical_studies": ["uq_technical_studies_request_id"],
    "user_invitations": ["uq_user_invitations_token_hash"],
    "user_legal_acceptances": ["ix_user_legal_acceptances_document_version_id"],
    "user_privacy_preference_history": ["ix_user_privacy_preference_history_user_id"],
    "users": ["uq_users_email"],
}

SEQUENCES = {
    "security_policy_id_seq": "politique_securite_id_seq",
    "construction_requests_number_seq": "demandes_construction_numero_seq",
    "projects_number_seq": "projets_numero_seq",
    "quote_settings_id_seq": "parametres_devis_id_seq",
    "matching_settings_id_seq": "parametres_mise_en_relation_id_seq",
}

# PostgreSQL conserve les références des contraintes mais pas celles du corps PL/pgSQL.
GUARD = """
CREATE OR REPLACE FUNCTION legal_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.{status} = 'DRAFT' THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Une version juridique publiée ne peut pas être supprimée';
    END IF;
    IF (NEW.{document_id}, NEW.version, NEW.{language}, NEW.{content}, NEW.{content_hash},
        NEW.{change_summary}, NEW.{requires_acceptance}, NEW.{effective_at})
       IS DISTINCT FROM
       (OLD.{document_id}, OLD.version, OLD.{language}, OLD.{content}, OLD.{content_hash},
        OLD.{change_summary}, OLD.{requires_acceptance}, OLD.{effective_at})
       OR NEW.{status} = 'DRAFT'
       OR (OLD.{status} = 'ARCHIVED' AND NEW.{status} <> 'ARCHIVED')
       OR (NEW.{published_at} IS DISTINCT FROM OLD.{published_at}
           AND NOT (OLD.{status} = 'SCHEDULED' AND NEW.{status} = 'ARCHIVED'))
    THEN
        RAISE EXCEPTION 'Une version juridique publiée est immuable';
    END IF;
    RETURN NEW;
END $$;
"""


def _rename(*, reverse: bool) -> None:
    names = {key: key for key in COLUMNS} if reverse else COLUMNS
    for table, (target, columns) in TABLES.items():
        source, destination = (target, table) if reverse else (table, target)
        if source != destination:
            op.rename_table(source, destination)
        for column in columns.split():
            old = COLUMNS[column] if reverse else column
            op.alter_column(destination, old, new_column_name=names[column])
        for index in INDEXES.get(table, ()):
            prefix = index[:3]
            field = index.removeprefix(prefix + table + "_")
            translated = f"{prefix}{target}_{COLUMNS.get(field, field)}"
            if translated == index:
                continue
            before, after = (translated, index) if reverse else (index, translated)
            if prefix == "uq_":
                op.execute(f'ALTER TABLE "{destination}" RENAME CONSTRAINT "{before}" TO "{after}"')
            else:
                op.execute(f'ALTER INDEX "{before}" RENAME TO "{after}"')
    for original, translated in SEQUENCES.items():
        before, after = (translated, original) if reverse else (original, translated)
        op.execute(f'ALTER SEQUENCE "{before}" RENAME TO "{after}"')
    op.execute(GUARD.format_map(names))


def upgrade() -> None:
    _rename(reverse=False)


def downgrade() -> None:
    _rename(reverse=True)
