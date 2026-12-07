# Rapport final de l'audit QA

7 décembre 2026, branche `feature/modules-metier`, modifications non commitées.

Le cycle complet (simulation, demande, visite, étude, devis, projet, suivi, réception, clôture) fonctionne sur trois navigateurs. Les 21 anomalies trouvées sont corrigées. 15 fonctions demandées par la mission n'existent pas, et l'inférence des modèles ML01 à ML06 reste bloquée faute de modèle.

## Chiffres

| Mesure | Valeur |
|---|---:|
| Fonctionnalités recensées | 61 |
| Testées et validées (`PASSED` ou `FIXED`) | 43 |
| Absentes (`NOT_IMPLEMENTED`) | 15 |
| Bloquées | 2 |
| Hors périmètre | 1 |
| Scénarios de la mission | 42, dont 37 validés, 2 absents, 2 bloqués, 1 non testé |
| Tests backend | 312 réussis, 0 échec |
| Tests frontend | 243 réussis, 0 échec |
| Exécutions Playwright | 42 réussies (14 par navigateur), 0 échec |
| Anomalies détectées, corrigées, restantes | 21, 21, 0 connue |
| dont P0, P1, P2, P3 | 2, 4, 9, 6 |
| Couverture backend, frontend | 96 %, 88,7 % |

« Validé » porte sur la partie qui existe : les manques de chaque scénario sont notés dans [TEST_SCENARIOS.md](TEST_SCENARIOS.md).

## Résultats par domaine

- **Sécurité :** 464 vérifications d'autorisation conformes, 0 vulnérabilité connue. Gitleaks et ZAP non exécutés. [Détail](SECURITY_REPORT.md)
- **Performance :** plus de blocage à 100 utilisateurs, 0 erreur à 200. [Détail](PERFORMANCE_REPORT.md)
- **PostgreSQL :** 156 comparaisons avec l'interface, 0 écart. [Détail](DATABASE_REPORT.md)
- **Interface :** 280 rendus, 0 violation axe, 0 débordement. [Détail](UI_UX_REPORT.md)
- **IA :** l'application fonctionne sans modèle. [Détail](AI_INTEGRATION_REPORT.md)
- **Couverture et corrections :** [fonctionnalités](FUNCTIONAL_COVERAGE.md), [anomalies](BUG_TRACKER.md), [corrections](FIX_REPORT.md), [non-régression](REGRESSION_REPORT.md)

## Décisions attendues

1. **Proposition de planning.** Après validation par l'ingénieur, elle crée des étapes et des tâches. Le cahier des charges le prévoit (RG15), la mission l'interdit (règle 12). Je n'ai rien changé.
2. **Ingénieur « indisponible ».** L'administrateur peut quand même l'affecter. Faut-il l'interdire ou seulement l'avertir ?
3. **Fonctions absentes.** Lesquelles sont nécessaires pour la soutenance ? Les plus visibles : réserves à la réception, centre de notifications, pièces jointes à la demande, lots et taxes du devis.

## Risques restants

- Connexion Google jamais testée avec les vrais serveurs.
- Charge au-delà de 200 utilisateurs et endurance non testées.
- Avancement calculé en moyenne simple : une tâche d'un jour compte autant qu'une tâche de vingt jours.
- Jours fériés à date lunaire absents du calendrier du chemin critique.
- Valeurs du référentiel d'estimation non vérifiées.

## Fichiers modifiés

Backend : `core`, `db`, `admin`, `projects`, `construction`, `quotes`, `estimation`, une migration, `qa/` et 8 nouveaux fichiers de tests. Frontend : menus, animations, visite, chemin critique, devis. Liste exacte : `git status`.
