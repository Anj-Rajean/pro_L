# Éditeur de devis

L’éditeur conserve les lots, les prestations et le récapitulatif financier. Les rubriques
Prestations, Conditions, Documents et Historique utilisent les données enregistrées du dossier.
Documents donne accès au PDF ; Historique montre les versions et leur comparaison, pas chaque
frappe du brouillon. La liste peut être filtrée par date de création, bornes incluses.

## Préparation interne

`POST /api/v1/quotes/{quote_id}/review` reçoit `{ "state": "verification" }`,
`{ "state": "pret" }` ou `{ "state": "brouillon" }`.

L’ingénieur responsable disposant de `quotes.manage_assigned` peut démarrer la vérification,
puis marquer le devis prêt. Des prestations, une TVA et une validité courante sont nécessaires.
Un retour au brouillon est possible. Toute sauvegarde de contenu remet cet état au brouillon.
Les transitions sont auditées, contrôlées dans le service et verrouillent la ligne du devis.
Le statut contractuel reste `brouillon` jusqu’à la transmission : la préparation reste invisible
au client. Une vérification en cours bloque la transmission. Pour compatibilité avec les flux
existants, la transmission directe d’un brouillon demeure possible.

La migration `e101abcd0004` ajoute `quotes.review_state` ; son retour arrière supprime ce champ.
Aucune intégration externe supplémentaire n’est nécessaire pour ces ajouts.

## Consultation et navigation

La liste `/devis` expose les statuts par le paramètre `statut` : `brouillons`,
`verification`, `prets`, `transmis`, `acceptes`, `refuses` et `revision`.
La préparation interne est dérivée de `review_state`, uniquement pour les brouillons.
Les paramètres `q`, `du`, `au`, `tri` et `page` conservent recherche, période, tri et pagination
(20 devis par page). Le retour depuis le détail reprend l’URL de liste transmise dans l’état
React Router ; l’accès direct au détail revient à `/devis`.

Les devis en consultation proposent les quatre rubriques, la sélection d’un lot et les PDF.
Les remarques du client restent visibles immédiatement. Une demande de modification peut
ouvrir une nouvelle version par le flux existant, sans écraser l’ancienne.
Le menu général conserve son lien Devis et ajoute une rubrique de statuts filtrée par permissions.

Le PDF embarque le logo dans le paquet Python, utilise les couleurs IOLTY et regroupe
les prestations par lot, avec colonne de remise et sous-total HT. Les montants restent
ceux du serveur. Aucun nouvel endpoint ou migration n’est nécessaire pour cette harmonisation.
