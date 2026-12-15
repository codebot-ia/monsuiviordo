/* MonSuiviOrdo — service worker : application disponible hors ligne. */
const RACINE = new URL("./", self.location).pathname;

// La préprod (sous-dossier GitHub Pages) partage l'origine avec la prod : les
// caches doivent donc être préfixés par le périmètre, sinon les deux versions
// se marcheraient dessus.
const PERIMETRE = RACINE.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\//g, "-");
const BASE_CACHE = "monsuiviordo-v1.23.0";
// Préfixe des caches de CE périmètre : la prod (« monsuiviordo-v… ») ne touche
// jamais aux caches de la préprod (« monsuiviordo-preprod@monsuiviordo-v… »).
const PREFIXE_CACHE = PERIMETRE ? `${PERIMETRE}@monsuiviordo-v` : "monsuiviordo-v";
const VERSION = PERIMETRE ? `${PERIMETRE}@${BASE_CACHE}` : BASE_CACHE;

const FICHIERS_APPLICATION = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/style.css",
  "./assets/app.js",
  "./assets/composants.js",
  "./assets/logique.js",
  "./assets/rendez-vous.js",
  "./assets/vue-rendez-vous.js",
  "./assets/traitement-image.js",
  "./assets/scan.js",
  "./assets/cadrage.js",
  "./assets/polices/plex-sans-400.woff2",
  "./assets/polices/plex-sans-500.woff2",
  "./assets/polices/plex-sans-600.woff2",
  "./assets/polices/plex-mono-400.woff2",
  "./assets/icone-192.png",
  "./assets/badge-96.png",
  "./assets/icone-512.png",
  "./assets/ocr/tesseract.min.js",
  "./assets/ocr/worker.min.js"
];

self.addEventListener("install", (evenement) => {
  // « cache: reload » : le pré-cache doit lire le réseau, pas la copie HTTP que
  // le navigateur garde quelques minutes — sinon une mise en ligne récente est
  // figée dans le cache du service worker dès l'installation.
  evenement.waitUntil(
    caches
      .open(VERSION)
      .then((cache) =>
        Promise.all(
          FICHIERS_APPLICATION.map((fichier) =>
            fetch(new URL(fichier, self.location).href, { cache: "reload" })
              .then((reponse) => (reponse && reponse.ok ? cache.put(fichier, reponse) : null))
              .catch((erreur) => console.warn("Pré-cache incomplet :", fichier, erreur))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (evenement) => {
  evenement.waitUntil(
    caches
      .keys()
      .then((noms) => Promise.all(
        noms
          .filter((nom) => nom.startsWith(PREFIXE_CACHE) && nom !== VERSION)
          .map((nom) => caches.delete(nom))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evenement) => {
  const requete = evenement.request;
  if (requete.method !== "GET") return;

  const url = new URL(requete.url);
  const memeOrigine = url.origin === self.location.origin;

  // Navigation : réseau d'abord, cache en secours (fonctionne hors ligne).
  if (requete.mode === "navigate") {
    // Seule la page racine de ce périmètre nous concerne : un sous-dossier
    // (préprod) est une autre application, avec son propre service worker.
    const pageRacine = url.pathname === RACINE || url.pathname === `${RACINE}index.html`;
    if (!pageRacine) return;
    evenement.respondWith(
      fetch(requete)
        .then((reponse) => {
          const copie = reponse.clone();
          caches.open(VERSION).then((cache) => cache.put("./index.html", copie));
          return reponse;
        })
        .catch(() => caches.match("./index.html").then((cache) => cache || caches.match("./")))
    );
    return;
  }

  // Ressources d'un sous-dossier (préprod) : gérées par le service worker de
  // ce sous-dossier, jamais mises en cache par celui de la prod.
  if (url.pathname.startsWith(`${RACINE}preprod/`)) return;

  if (!memeOrigine) {
    // Ressources externes (moteur OCR) : cache après le premier téléchargement.
    if (/jsdelivr|unpkg|tessdata|tesseract/i.test(url.hostname + url.pathname)) {
      evenement.respondWith(
        caches.match(requete).then(
          (enCache) =>
            enCache ||
            fetch(requete).then((reponse) => {
              const copie = reponse.clone();
              caches.open(VERSION).then((cache) => cache.put(requete, copie));
              return reponse;
            })
        )
      );
    }
    return;
  }

  // Moteur OCR (plusieurs mégaoctets, jamais modifié entre deux versions) :
  // cache d'abord.
  if (/\/assets\/ocr\//.test(url.pathname)) {
    evenement.respondWith(
      caches.match(requete).then(
        (enCache) =>
          enCache ||
          fetch(requete).then((reponse) => {
            const copie = reponse.clone();
            caches.open(VERSION).then((cache) => cache.put(requete, copie));
            return reponse;
          })
      )
    );
    return;
  }

  // Reste de l'application (HTML, JS, CSS, manifeste) : réseau d'abord, sans
  // passer par le cache HTTP du navigateur — une mise en ligne est ainsi visible
  // au rechargement suivant, même quand un module importé n'a pas de « ?v= ».
  // Le cache ne sert qu'en secours, hors ligne.
  evenement.respondWith(
    fetch(requete, { cache: "no-store" })
      .then((reponse) => {
        const copie = reponse.clone();
        caches.open(VERSION).then((cache) => cache.put(requete, copie));
        return reponse;
      })
      .catch(() => caches.match(requete).then((enCache) => enCache || Response.error()))
  );
});

/* ------------------------------------------------------- rappels de prise */

const BASE_CLES = "monsuiviordo-rappels";
const MAGASIN_CLES = "cles";
const NOM_CLE = "aes";

function lireCleChiffrement() {
  return new Promise((resoudre) => {
    let requete;
    try {
      requete = indexedDB.open(BASE_CLES, 1);
    } catch (erreur) {
      resoudre(null);
      return;
    }
    requete.onupgradeneeded = () => {
      if (!requete.result.objectStoreNames.contains(MAGASIN_CLES)) requete.result.createObjectStore(MAGASIN_CLES);
    };
    requete.onerror = () => resoudre(null);
    requete.onsuccess = () => {
      const base = requete.result;
      try {
        const lecture = base.transaction(MAGASIN_CLES, "readonly").objectStore(MAGASIN_CLES).get(NOM_CLE);
        lecture.onsuccess = () => resoudre(lecture.result || null);
        lecture.onerror = () => resoudre(null);
      } catch (erreur) {
        resoudre(null);
      }
    };
  });
}

function octetsDeBase64Url(texte) {
  const base64 = String(texte).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
}

// Le serveur ne transporte qu'un bloc chiffré : le texte du rappel se relit ici,
// avec la clé de l'appareil, jamais côté serveur.
async function lireRappel(donnees) {
  if (!donnees) return null;
  const tout = octetsDeBase64Url(donnees.text());
  const cle = await lireCleChiffrement();
  if (!cle) return null;
  const clair = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: tout.slice(0, 12) },
    cle,
    tout.slice(12)
  );
  return JSON.parse(new TextDecoder().decode(clair));
}

self.addEventListener("push", (evenement) => {
  evenement.waitUntil(
    (async () => {
      let rappel = null;
      try {
        rappel = await lireRappel(evenement.data);
      } catch (erreur) {
        console.warn("Rappel illisible :", erreur);
      }
      await self.registration.showNotification((rappel && rappel.titre) || "Rappel de prise", {
        body: (rappel && rappel.corps) || "Ouvre l'application pour voir tes prises.",
        icon: "./assets/icone-192.png",
        badge: "./assets/badge-96.png",
        lang: "fr",
        tag: "prise",
        data: { url: self.registration.scope }
      });
    })()
  );
});

self.addEventListener("notificationclick", (evenement) => {
  evenement.notification.close();
  const cible = (evenement.notification.data && evenement.notification.data.url) || self.registration.scope;
  evenement.waitUntil(
    (async () => {
      const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const ouverte = fenetres.find((client) => client.url.startsWith(self.registration.scope));
      if (ouverte) return ouverte.focus();
      return self.clients.openWindow(cible);
    })()
  );
});

// Le préfixe sert au périmètre du service worker (sous-dossier GitHub Pages).
self.MONSUIVIORO_RACINE = RACINE;
