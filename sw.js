/* MonSuiviSanté — service worker : application disponible hors ligne. */
const RACINE = new URL("./", self.location).pathname;

// La préprod (sous-dossier GitHub Pages) partage l'origine avec la prod : les
// caches doivent donc être préfixés par le périmètre, sinon les deux versions
// se marcheraient dessus.
const PERIMETRE = RACINE.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\//g, "-");
const BASE_CACHE = "monsuiviordo-v1.26.0";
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
  "./assets/barre-jour.js",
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

/* ---------------------------------------------------------------- rappels */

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

// Images du rappel, inscrites dans le service worker : Android les demande à
// l'affichage sans passer par le pré-cache, et un téléphone en veille n'a pas
// toujours le réseau à ce moment-là. Il affichait alors une cloche et un « C »
// (l'initiale de codebot-ia.github.io). Copies exactes de assets/icone-192.png
// et assets/badge-96.png, vérifiées par tests/version.test.mjs.
const ICONE_RAPPEL = "data:image/png;base64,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";
const PASTILLE_RAPPEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAABaUlEQVR42u3c7U0DMQwG4A7CIgzSQViEQRiERRgkxBJIx48iiHu9s/U8CyD5zdfFoZcLAAAAAAAAAFvP08v09uV1uk4q84DCv0/jho8pglGpHcQIH38Us0LFDiq+EHYQS8tYEEuW6iXFmj4WxX6hgkmxlIwEFUwaSY6nAhCAKgpAAAhAAAhAAAhAAAhAAAjgMb6b56OY6CVEs/9pKln4GHmrnayziSDKFX80U6bHHH3Y0VSJmfDbu50OTr0ndB79JWZB5gVDpdPRaQOoeNxs9dJCAAeL9bF78ePbxvnf98BtXb5+y7437XwSKvPWtONmHDO71MVcpxDKFX/7ZVz5aqLVvzxdF93j6mDl75btA+iICUAAAhCAAAQgAAEIQAACEIAABCAAASCAorLX2W41kzIvLU79gqGKGMGrAfj9uANngdF/Z//pMZft4XaYCbFpK/7Oe0IEsT0dxYiPGeJH+gAAAAAAAAB++ARGr2M69pzT2gAAAABJRU5ErkJggg==";

self.addEventListener("push", (evenement) => {
  evenement.waitUntil(
    (async () => {
      let rappel = null;
      try {
        rappel = await lireRappel(evenement.data);
      } catch (erreur) {
        console.warn("Rappel illisible :", erreur);
      }
      const surRendezVous = Boolean(rappel && rappel.vue === "rendez-vous");
      await self.registration.showNotification((rappel && rappel.titre) || "Rappel de prise", {
        body: (rappel && rappel.corps) || "Ouvre l'application pour voir tes prises.",
        icon: ICONE_RAPPEL,
        badge: PASTILLE_RAPPEL,
        lang: "fr",
        // Un tag par sujet : un rendez-vous à chercher n'efface pas une prise.
        tag: surRendezVous ? "rendez-vous" : "prise",
        data: surRendezVous ? { url: `${self.registration.scope}#rendez-vous`, vue: "rendez-vous" } : { url: self.registration.scope }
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
      if (ouverte) {
        const vue = evenement.notification.data && evenement.notification.data.vue;
        if (vue) ouverte.postMessage({ vue });
        return ouverte.focus();
      }
      return self.clients.openWindow(cible);
    })()
  );
});

// Le préfixe sert au périmètre du service worker (sous-dossier GitHub Pages).
self.MONSUIVIORO_RACINE = RACINE;
