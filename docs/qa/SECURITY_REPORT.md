# Sécurité

Tests exécutés uniquement sur les bases de test et sur des piles locales isolées.

| Contrôle | Statut | Preuve |
|---|---|---|
| Autorisations de 109 opérations, 464 vérifications (anonyme, suspendu, autre client, autre ingénieur, rôles) | PASSED | `reports/permissions.csv` |
| Injection SQL, XSS, CSRF, affectation de masse, élévation de privilèges | PASSED | `test_security.py`, `test_admin.py` |
| Accès aux données d'autrui (IDOR) | PASSED | matrice, `test_qa_multi_projects.py` |
| Contournement de la MFA, rejeu de codes et de jetons | PASSED | `test_mfa.py`, `test_auth_flow.py`, `test_critical_refusals.py` |
| Fichiers invalides, piégés ou privés | PASSED | `test_profile.py`, `test_workflow.py` |
| Limitation des tentatives | PASSED | `test_security.py` |
| En-têtes, CSP, CORS | PASSED | `reports/securite.txt` |
| Secrets dans les journaux de la pile Docker | PASSED, 0 ligne sur 792 | `reports/securite.txt` |
| Bandit | PASSED, 0 alerte (3 exceptions `nosec` déjà présentes) | `reports/securite.txt` |
| pip-audit et npm audit | PASSED, 0 vulnérabilité connue | exécutés le 7 décembre 2026 |
| Gitleaks | BLOCKED, outil absent | Remplacé par une recherche de motifs courants dans l'historique git : 0 résultat. Moins complet que Gitleaks |
| OWASP ZAP | BLOCKED, outil absent | — |

## À savoir

- `/api/v1/health` répond 200 même si PostgreSQL est arrêté : la route indique seulement que l'API tourne.
- L'en-tête HSTS n'est envoyé que par l'API. En production, il doit être posé par le serveur HTTPS.
- Un audit fait par le développeur ne remplace pas un test d'intrusion indépendant.
