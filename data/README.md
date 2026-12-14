# Provenance et limites

L’extrait CSV provient du portail de la [Ville de Chicago, Chicago Traffic Tracker](https://data.cityofchicago.org/d/n4j6-wkkf). Il reprend 1 000 enregistrements du [point d’accès JSON](https://data.cityofchicago.org/resource/n4j6-wkkf.json), horodatés le 30 avril 2026 vers 01 h 10, heure locale. Le sous-ensemble des colonnes est conservé sous son nom de publication. Les identifiants et noms de rue proviennent de la Ville. Le fichier embarqué fixe la sélection et permet de reproduire le projet. L’ordre de retour de l’API sans tri peut changer.

La [publication de la municipalité](https://data.cityofchicago.org/stories/s/c28d-stgw) explique l’arrêt de la série au 30 avril 2026. Il n’existe aucune prétention à fournir le trafic actuel. L’[archive 2024–2026](https://data.cityofchicago.org/d/4g9f-3jbs) est une extension possible. Elle n’est pas incluse dans le jeu d’apprentissage. Voir aussi les [conditions du portail](https://www.chicago.gov/city/en/narr/foia/data_disclaimer.html).

| Champ | Interprétation |
|---|---|
| segmentid, street, _direction | Identifiant de l’arc, nom de la rue et sens |
| _fromst, _tost | Noms des deux voies transversales |
| _length | Longueur en miles. Le programme applique le facteur 1,609344 |
| start_lon, _lif_lat, _lit_lon, _lit_lat | Longitude et latitude des deux extrémités |
| _traffic | Vitesse estimée en mph. 694 valeurs à −1 et une à zéro sont exclues du routage sur archive |
| _last_updt | Date locale publiée |

La médiane des vitesses positives par rue, ou la médiane globale si elle manque, calibre le générateur. Les vitesses calculées sur les dates du 6 au 14 octobre 2025 sont des scénarios synthétiques. Ces dates servent d’index calendaire et ne correspondent à aucun historique observé de cette période. Les données de simulation et les valeurs archivées disposent de vues séparées.
