# Chicago Trafic pour Windows

Un double-clic sur Chicago-Trafic.exe suffit. Le programme extrait sa propre version du projet sous %LOCALAPPDATA%\ChicagoTrafic. Il utilise Docker Desktop avec des conteneurs Linux. Aucun Python local n’est nécessaire au lancement. Prévoir un accès Internet pour les images et les dépendances lors du premier démarrage, environ 8 Go de mémoire disponibles pour Docker et idéalement 15 Go libres. La fenêtre indique les ports réellement disponibles.

Le lanceur démarre le moteur si nécessaire, construit les services, attend le planificateur Airflow et déclenche le DAG chicago_trafic. Il suit l’exécution en cours si elle existe. La recette vérifie la publication du DAG, les comptes Gold, le cube, les métriques MLflow, le tableau de bord et Grafana. Il vérifie ensuite que l’offset du flux continu progresse. Le tableau de bord s’ouvre dans le navigateur.

Le chargement initial passe par Kafka Connect, le sujet trafic et Spark Structured Streaming, avec 52 000 mesures simulées. Le service direct émet ensuite une trame de 1 000 vitesses synthétiques toutes les huit secondes dans le sujet trafic-direct. Il relit chaque trame dans Kafka, vérifie le contenu et applique les coefficients appris par Spark MLlib avec NumPy. Ce flux actualise la carte, les durées et les indicateurs instantanés. Le cube conserve la dernière publication validée par Airflow. Il ne s’agit pas de mesures routières actuelles.

Le bouton « Suspendre le direct » gèle le suivi et redonne accès aux créneaux du rejeu. « Relancer » déclenche un nouveau passage si aucun calcul ne tourne. « Arrêter » arrête uniquement les conteneurs du lanceur et conserve les données. Fermer la fenêtre ne supprime rien et laisse les services actifs. Le bouton « Démo hors ligne » ouvre la carte autonome avec les 144 créneaux embarqués. Si Docker ne démarre pas, la démo permet de continuer sans les services Big Data.

Le lanceur utilise un projet Compose séparé, chicago-trafic-win. Les mots de passe locaux restent sur la machine. Le bouton « Accès » indique où les retrouver, sans les écrire dans le journal. Le fichier demarrage.log et les sources sont disponibles dans le dossier local. Le programme ne publie rien en ligne.

