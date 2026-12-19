# Analyse du trafic routier et optimisation des itinéraires à Chicago

Ce projet calcule le chemin le plus rapide sur un graphe orienté de 1 000 tronçons. Il compare son temps et sa distance au trajet le plus court, avec ou sans fermeture d’un arc. Les données géographiques viennent de la ville de Chicago. Le jeu temporel d’apprentissage est synthétique.

## 1. Essai immédiat

Pour comparer **deux voitures en mouvement**, ouvrir [la navigation dynamique](out/Chicago-Navigation.html), puis cliquer sur **Lancer le trajet**. À 08 h 23, la voiture turquoise réévalue le temps restant et évite un ralentissement sur Western. L’orange suit le trajet initial. Le [guide de navigation](navigation/README.md) propose aussi un exemple de changement de route déclenché par les seules mesures de trafic et explique la connexion au flux Kafka de la version Windows.

### Tableau de bord initial

Ouvrir **out/Chicago.html** dans Chrome, Edge ou Firefox. Le fichier contient le réseau, le modèle local et 144 instants du neuvième jour. Il fonctionne sans connexion et sans bibliothèque externe.

1. Conserver les points 187 et 487, l’heure de 8 h 20 et la prévision à dix minutes. L’option rapide prend 33 min 55 s pour 12,91 km, contre 41 min 40 s pour 11,99 km.
2. Cliquer sur **Fermer un tronçon**. Le trajet évite alors le tronçon 397 de Western. Sa durée prévue passe à 53 min 04 s.
3. Réinitialiser et lancer la lecture. Modifier les points ou cliquer sur les carrefours. Le premier clic choisit le départ, le suivant l’arrivée.
4. Sélectionner **Archive du 30 avril 2026**. Seuls 305 arcs ont une vitesse strictement positive. Le message d’absence de chemin est attendu sur la paire initiale. Choisir l’exemple Garfield / Halsted vers Ashland / 47th pour obtenir 3,22 km en 4 min 45 s.
5. Développer la section par rue et par heure. Les valeurs de cette section restent celles de la simulation en mode autonome.

La démo embarquée utilise une régression NumPy. Après exécution du DAG, le tableau de bord HTTP utilise les prévisions MLlib et le cube Gold. Il affiche la provenance en haut à droite.

## 2. Déploiement Docker Compose

Prévoir Python 3.11 ou 3.12 pour le lanceur, Docker Desktop en mode conteneurs Linux ou Docker Engine avec Compose v2. Pour le premier essai, prévoir environ 8 Go de mémoire disponibles pour Docker, une quinzaine de Go d’espace libre et un accès aux registres Docker, à PyPI, aux dépôts Debian et à Maven Central. Ce sont des estimations de confort, à adapter à la machine.

Depuis la racine extraite, sous Windows utiliser `py -3.12` à la place de `python` si nécessaire.

```sh
python start.py --test
python start.py --check
python start.py
```

Le lanceur crée un fichier local .env avec un mot de passe Grafana aléatoire à la première utilisation. Il valide la configuration, construit les images et attend la première publication. Le DAG **chicago_trafic** se lance une fois à la création. Si le moteur est arrêté, démarrer Docker Desktop puis relancer la dernière commande. Pour relancer une expérience, utiliser le déclenchement manuel dans Airflow. Ne pas lancer plusieurs copies du projet sous le même nom Compose.

| Adresse | Fonction |
|---|---|
| [localhost:8080](http://localhost:8080) | Airflow, utilisateur admin, mot de passe généré au premier démarrage |
| [localhost:5050](http://localhost:5050) | MLflow, expérience « Chicago - vitesse à dix minutes » |
| [localhost:8090](http://localhost:8090) | Tableau de bord métier et moteur Dijkstra sur les données Gold |
| [localhost:8090/health](http://localhost:8090/health) | Comptages, correction, test et identifiant de l’expérience |
| [localhost:8090/catalogue](http://localhost:8090/catalogue) | Catalogue dynamique des tables Delta |
| [localhost:8090/cube](http://localhost:8090/cube) | Vue par rue et heure, toutes directions |
| [localhost:3000/d/trafic](http://localhost:3000/d/trafic) | Grafana, utilisateur admin, mot de passe GRAFANA_PASSWORD dans .env |

Pour lire le mot de passe local d’Airflow après initialisation, utiliser cette commande hors partage d’écran.

```sh
docker compose exec airflow cat /work/airflow/standalone_admin_password.txt
```

Pour observer l’exécution ou arrêter les conteneurs en conservant les données, utiliser les commandes suivantes.

```sh
docker compose ps
docker compose logs --tail 100 connect airflow
docker compose exec airflow airflow dags list-import-errors
docker compose stop
```

Pour un nouveau passage à 17 h 30, déclencher le DAG avec le paramètre slot égal à 105.

```sh
docker compose exec airflow airflow dags trigger chicago_trafic --conf '{"slot":105}'
```

Le paramètre slot varie de 0 à 143. Il indique le dernier créneau du neuvième jour en mode huit jours. Le tableau de bord Spark offre les créneaux déjà reçus, la démo autonome couvre la journée entière. Le rafraîchissement de la publication interroge la version toutes les sept secondes. Vérifier que l’identifiant de l’exécution a changé après un nouveau passage. Au redémarrage, une publication antérieure peut encore être visible. Lancer manuellement le DAG pour recalculer les données si le premier passage a déjà eu lieu.

## 3. Architecture

Le schéma est en page 6 du rapport. Airflow pilote les quatre tâches du DAG. Les services Kafka, Connect et Grafana restent indépendants du cycle de vie d’une tâche. Le lot et le flux utilisent les mêmes règles de qualité. Les paquets sont bornés pour obtenir une démonstration reproductible sur un poste local.

| Étape | Implantation |
|---|---|
| Historique | traffic.py génère le CSV par jour et par pas. jobs/load.py conserve le lot dans le volume runtime. |
| Rejeu | jobs/load.py émet les relevés JSON. Kafka Connect lit le fichier en continu et écrit dans le sujet trafic. Un consommateur contrôle le marqueur final. |
| Bronze | Spark conserve le texte brut des deux sources et les métadonnées d’ingestion. Structured Streaming utilise un point de reprise Delta en mode availableNow. |
| Silver | Great Expectations vérifie les champs, la source et la vitesse. Spark isole les erreurs et déduplique par couple id et step. |
| Gold | Une anti-jointure retient le flux sur les clés communes. Le cube groupe les lignes par rue, heure et sens. Les exemples ML proviennent du lot figé. |
| ML | Spark MLlib ajuste une régression linéaire. MLflow reçoit les coefficients, les métriques, les paramètres et la sauvegarde du modèle. |
| Restitution | Le serveur Python publie la vue Gold sur le port 8090. Le tableau de bord calcule les chemins dans le navigateur. Les requêtes SQL sont dans queries.sql. |
| Suivi technique | Prometheus collecte les métriques toutes les cinq secondes. Grafana charge automatiquement le tableau de bord provisionné. |

Le fichier [data/README.md](data/README.md) décrit les données, les conversions, les valeurs exclues et les sources municipales. Le trafic publié s’arrête au 30 avril 2026. La plateforme démontre une ingestion en flux par rejeu. Elle ne fournit pas les conditions routières actuelles.

## 4. Reproduction indépendante de Docker

Seul NumPy est nécessaire pour régénérer le jeu et la démo. La référence locale fournie a été calculée avec NumPy 2.3.5. Le moteur conteneurisé possède ses propres dépendances isolées. Les tests unitaires utilisent la bibliothèque standard et le HTML déjà inclus.

```sh
python -m pip install numpy==2.3.5
python local.py
python audit.py
python start.py --test
python traffic.py --days 8 --out historique.csv
```

Le générateur fixe une graine par créneau. Les références viennent des vitesses d’archive, converties en km/h. La démonstration est indexée sur un calendrier fictif. La version autonome mesure les erreurs de prévision sur un jour postérieur aux sept jours d’entraînement.

Pour dimensionner le traitement, définir TRAFFIC_DAYS=90 dans .env avant le lancement ou générer uniquement le CSV avec `python traffic.py --days 90 --out historique90.csv`. La génération étendue représente 12 960 000 mesures avant le rejeu. Le fichier est écrit progressivement. Laisser de la place pour le CSV, les écritures Delta et les fichiers temporaires. Le profil long n’a pas été exécuté pendant la préparation.

## 5. Recette et limites

| Vérification | Résultat local |
|---|---|
| 9 tests Python | Réussis sur les données, les trajets, la fermeture, les entrées invalides et les tailles de jeu |
| Chrome | Départ, arrivée, inversion, lecture de scénarios, archive, fermeture, zoom et affichage étroit |
| Régression NumPy | MAE 2,06911 km/h et RMSE 3,24817 km/h. Persistance 2,27037 et 3,55287 km/h |
| Audit SQLite | 1 152 000 lignes historiques, 52 000 du rejeu, 1 000 communes et 1 203 000 clés uniques |
| Compose | Validation syntaxique des huit services. Aucun moteur Docker Linux joignable lors de la préparation |
| Exécution distribuée | À vérifier sur Docker. Les résultats NumPy et SQLite ne constituent pas des mesures Spark ou Kafka |

Le script **recette.py** contrôle des services déjà démarrés et les valeurs du profil par défaut. Le DAG vérifie lui-même les paramètres de chaque passage. Avant une soutenance en direct, vérifier les quatre tâches, la publication et le suivi dans Grafana.

```sh
python recette.py
```

En cas de problème, consulter [docs/Exploitation.md](docs/Exploitation.md). Le routage utilise un instantané fixe des vitesses, un réseau artériel partiel et des carrefours rapprochés à 75 m. Aucune restriction fine de virage, navigation GPS ou garantie de délai n’est incluse.

## 6. Dossier pédagogique

Les PDF, les diapositives et une fiche de contribution remplissable sont dans docs. La répartition est proposée et doit correspondre aux contributions effectives. Un dépôt Git autonome accompagne les sources sous forme de bundle dans le dossier de livraison. Son historique initial ne prétend pas représenter les contributions individuelles.
