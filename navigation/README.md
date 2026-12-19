# Chicago Trafic — Navigation dynamique

Deux voitures partent du même carrefour, à la même seconde, avec le même itinéraire. Sur une même voie au même instant, elles roulent à la même vitesse. Seule la voiture turquoise peut modifier son trajet. L’orange sert de référence.

## Deux essais reproductibles

Ouvrir **out/Chicago-Navigation.html** dans un navigateur récent. Aucun serveur ni accès Internet n’est nécessaire. À la vitesse ×60, une seconde de lecture représente une minute du trajet. Laisser l’onglet visible pour faire avancer les voitures.

1. Dans **Scénario guidé**, cliquer sur **Lancer le trajet** et laisser la simulation se terminer. Les deux voitures quittent Western / Fullerton à 08 h 20 pour Halsted / 31st. Trois secondes plus tard, le tronçon 391 de Western passe à 3 km/h. La voiture turquoise bifurque par North. Le bilan affiche 36 min 26 s contre 50 min 49 s, soit 14 min 23 s gagnées.
2. Dans **Trajet libre**, garder les mêmes carrefours (187 et 487), choisir **18:20** et lancer sans toucher aux incidents. À 18 h 30, les nouvelles vitesses suffisent à déclencher un détour par Ashland. La voiture turquoise parcourt 14,18 km en 30 min 33 s. L’orange parcourt 12,91 km en 35 min 42 s. Dans cet exemple, le trajet le plus rapide est plus long de 1,27 km.

Les résultats dépendent de l’heure et du scénario. Un recalcul peut conserver l’itinéraire actuel. Une prévision peut se tromper et la voiture orange peut arriver la première. Les durées et les écarts sont arrondis séparément à la seconde.

## Essayer une fermeture

Dans **Trajet libre**, choisir les deux carrefours dans les listes ou sur la carte, puis lancer le trajet. Sélectionner une voie encore à parcourir, ou conserver le choix automatique pour privilégier un détour possible. Cliquer sur **Fermer la voie**. Une voiture déjà engagée peut sortir. Si la voiture orange arrive devant la fermeture, elle attend la réouverture. Un incident dure 30 minutes simulées et peut être levé plus tôt. Un seul incident est actif à la fois.

Utiliser la cible pour suivre la voiture turquoise et le cadre pour voir les deux itinéraires. Les icônes sont légèrement décalées pour rester visibles quand les voitures se suivent. Le journal explique chaque décision. **Exporter les trajets CSV** enregistre les passages aux carrefours, les tronçons parcourus, les temps et les distances. Attendre les deux arrivées pour obtenir un fichier complet.

## Flux Kafka dans la version Windows

Ouvrir **Chicago-Navigation.exe** sur Windows x64. La fenêtre lance [la carte locale](http://127.0.0.1:8091/) et doit rester ouverte. Le mode **Flux Kafka** utilise le service de Chicago Trafic 1.2 déjà lancé sur le même ordinateur. Lorsque le témoin indique **Kafka · connecté**, choisir les carrefours et lancer le trajet. Les deux autres modes fonctionnent indépendamment de ce service.

La passerelle lit uniquement le dernier message de `http://127.0.0.1:8090/direct`. Chaque message du flux `trafic-direct` représente dix minutes simulées. La lecture à ×75 consomme les messages dans l’ordre au début de chaque créneau. Si le message suivant tarde, les voitures attendent. Si un créneau est perdu ou si la session change, réinitialiser le trajet. Les incidents restent dans l’onglet. La fermeture de la fenêtre de navigation laisse les services du projet actifs.

## Comment la décision est prise

Un tronçon est une portion de rue parcourue dans un sens entre deux carrefours. À chaque nouvelle mesure, incident ou réouverture, le moteur conserve la distance déjà parcourue et calcule le temps nécessaire pour terminer la voie engagée. Depuis le prochain carrefour, il cherche l’arrivée la plus tôt possible avec un algorithme de Dijkstra dont les coûts varient selon l’heure de passage. La voiture change de route seulement si le nouveau trajet est estimé plus rapide.

Le moteur utilise la vitesse mesurée pendant le créneau courant et la prévision à dix minutes pour le suivant. Cette première prévision vient de Spark en mode Kafka et du modèle NumPy en mode local. Ensuite, le modèle local est réappliqué jusqu’à deux heures. Au-delà, la dernière vitesse prévue reste constante. Les voitures avancent avec les mesures disponibles à chaque instant. Les mesures futures du rejeu restent hors du calcul. Une vitesse inférieure à la moitié de la référence est comptée comme trafic très ralenti, arrêts compris.

Le [réseau de Chicago](../data/README.md) couvre 1 000 tronçons orientés. Les 392 carrefours proposés permettent des parcours dans les deux sens entre points sélectionnés. Les vitesses et incidents sont simulés, y compris dans le flux Kafka. Cette expérience pédagogique sur un réseau partiel ne fournit pas de guidage routier réel.

## Reconstruction et vérification

L’archive contient le module de navigation et son jeu de référence. Le service Kafka de Chicago Trafic 1.2 reste séparé. Depuis la racine extraite, exécuter les commandes suivantes avec Python 3.12 et Node.js 20.

```sh
python navigation/build.py
node navigation/engine-test.cjs
```

Le premier script assemble le HTML avec les 144 relevés de **out/Chicago.html**. Pour régénérer aussi cet export, installer NumPy dans l’environnement Python et exécuter `python local.py` avant l’assemblage. Pour reconstruire la version Windows, fermer la fenêtre de navigation et exécuter `.\navigation\build.ps1` depuis PowerShell avec le lanceur Python 3.12 et le compilateur .NET Framework 4 x64.

Le test facultatif `node navigation/browser-test.cjs` utilise Playwright et Chrome. Définir la variable d’environnement `CHROME` si le navigateur est installé ailleurs que dans le répertoire Windows par défaut. Ce test couvre le bilan, la pause, la reprise, les incidents, le CSV, l’affichage mobile et un flux de test interrompu.
