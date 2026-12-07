# Feuille de route

| Phase | Mission | État | Preuve |
|---|---|---|---|
| P01 | Audit de l'architecture existante | Fait | Un booléen, une date et une page codée en dur, sans version |
| P02 | Modèles SQLAlchemy | Fait | `backend/app/legal/models.py` |
| P03 | Migrations Alembic | Fait | `39d4aecf7c29`, appliquée, annulée puis réappliquée sur la base de test |
| P04 | Services métier | Fait | `backend/app/legal/service.py` |
| P05 | Routes API publiques | Fait | `backend/app/legal/router.py` |
| P06 | Gestion des acceptations | Fait | `TestAcceptance` |
| P07 | Intégration à l'inscription | Fait | Formulaire, invitation et Google : `TestRegistration`, `test_google.py` |
| P08 | Nouvelles versions | Fait | `TestLifecycle`, scénarios E2E 4 à 6 |
| P09 | Page publique | Fait | `LegalPage.tsx` |
| P10 | Paramètres utilisateur | Fait | `LegalSettingsPage.tsx` |
| P11 | Administration | Fait | `AdminLegalPage.tsx`, `AdminLegalVersionPage.tsx` |
| P12 | Consentements facultatifs | Fait | `TestPrivacyPreferences`, filtre à l'entraînement compris |
| P13 | PDF | Fait | `backend/app/legal/pdf.py` |
| P14 | Notifications | Fait | Email à la publication d'une version exigeant un accord |
| P15 | Contrôles de sécurité | Fait | Contenu actif, champs interdits, accès, concurrence ; `bandit`, `pip-audit`, `npm audit` |
| P16 | Tests unitaires | Fait | [TEST_REPORT.md](TEST_REPORT.md) |
| P17 | Tests d'intégration | Fait | PostgreSQL réel |
| P18 | Tests End-to-End | Fait | Chromium, Firefox, WebKit |
| P19 | Corrections et non-régression | Fait | [TEST_REPORT.md](TEST_REPORT.md#anomalies-trouvées-et-corrigées) |
| P20 | Documentation | Fait | Ce dossier |

## Reste à la charge du responsable

1. Faire valider les CGU, puis les publier.
2. Compléter, faire valider et publier la politique de confidentialité et les mentions légales.
