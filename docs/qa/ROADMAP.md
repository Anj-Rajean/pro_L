# Feuille de route de l'audit QA

Dernière mise à jour : 7 décembre 2026. `[x]` : phase exécutée, avec ses limites écrites à côté.

- [x] **00 Audit et préparation** : base `iolty_qa` séparée, Mailpit, données déterministes (`backend/qa/seed.py`). Les outils QA refusent toute base dont le nom ne finit pas par `_qa`.
- [x] **01 Utilisateurs** (1 à 5)
- [x] **02 Simulation publique** (6) : pas de comparaison, ni de terrain, de sol ou de pente
- [x] **03 Demandes** (7, 8) : pas de brouillon, de pièces jointes ni de refus par l'ingénieur
- [x] **04 Visites techniques** (9) : planification ajoutée ; pas de photos ni de calendrier
- [x] **05 Études** (10 à 12)
- [x] **06 Devis** (13 à 15) : pas de lots, de remises ni de taxes
- [x] **07 Projets** (16)
- [x] **08 Planification** (17 à 22) : chemin critique et Gantt ajoutés ; pas de calendrier
- [x] **09 Matériaux** (23 à 25) : pas de catalogue de matériaux
- [x] **10 Suivi des travaux** (26 à 29) : 180 jours simulés
- [x] **11 Réception et clôture** (30, 31) : pas de réserves
- [x] **12 Notifications et tableaux de bord** (32, 33) : emails seulement
- [ ] **13 Intelligence artificielle** (34 à 37) : inférence réelle `BLOCKED` (aucun modèle) ; repli vérifié
- [x] **14 Scénario multiutilisateur** : 13 situations sur 15, P08 et P10 n'existent pas
- [x] **15 Autorisations** : 464 vérifications
- [x] **16 Sécurité** : Gitleaks et OWASP ZAP non exécutés (absents)
- [ ] **17 Charge et performance** (38 à 40) : jusqu'à 200 utilisateurs ; 250, 500, endurance et Lighthouse `NOT_TESTED`
- [x] **18 Interface** : 35 pages, 6 largeurs
- [x] **19 Résilience** (41, 42)
- [x] **20 Corrections** : 21 anomalies corrigées
- [x] **21 Tests automatisés** : trois navigateurs
- [x] **22 Vérification finale** : pile Docker et installation propre
- [x] **23 Rapports**
- [x] **Demande ajoutée** : menu de l'accueil dans toute l'application, animations GSAP

## Décisions attendues

Voir [FINAL_REPORT.md](FINAL_REPORT.md#décisions-attendues).
