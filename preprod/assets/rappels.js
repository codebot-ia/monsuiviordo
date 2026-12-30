/**
 * rappels.js — abonnement aux notifications et chiffrement du texte des rappels.
 *
 * La clé AES ne quitte jamais l'appareil : elle vit dans IndexedDB, à portée du
 * service worker (qui déchiffre à l'affichage) et de la page (qui chiffre à
 * l'envoi). Le serveur ne reçoit que des blocs opaques et leurs heures.
 */
const NOM_BASE = "monsuiviordo-rappels";
export const SERVEUR_RAPPELS = "https://monsuiviordo-rappels.servicesweb.workers.dev";
const MAGASIN_CLES = "cles";
const NOM_CLE = "aes";

const encodeur = new TextEncoder();

function ouvrirBase() {
  return new Promise((resoudre, rejeter) => {
    const requete = indexedDB.open(NOM_BASE, 1);
    requete.onupgradeneeded = () => {
      if (!requete.result.objectStoreNames.contains(MAGASIN_CLES)) requete.result.createObjectStore(MAGASIN_CLES);
    };
    requete.onsuccess = () => resoudre(requete.result);
    requete.onerror = () => rejeter(requete.error);
  });
}

function lire(base, nom) {
  return new Promise((resoudre, rejeter) => {
    const lecture = base.transaction(MAGASIN_CLES, "readonly").objectStore(MAGASIN_CLES).get(nom);
    lecture.onsuccess = () => resoudre(lecture.result || null);
    lecture.onerror = () => rejeter(lecture.error);
  });
}

function ecrire(base, nom, valeur) {
  return new Promise((resoudre, rejeter) => {
    const ecriture = base.transaction(MAGASIN_CLES, "readwrite").objectStore(MAGASIN_CLES).put(valeur, nom);
    ecriture.onsuccess = () => resoudre(valeur);
    ecriture.onerror = () => rejeter(ecriture.error);
  });
}

/** Clé de chiffrement de l'appareil, créée au premier usage. */
export async function cleChiffrement() {
  const base = await ouvrirBase();
  const existante = await lire(base, NOM_CLE);
  if (existante) return existante;
  const cle = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  return ecrire(base, NOM_CLE, cle);
}

function enBase64Url(octets) {
  return btoa(String.fromCharCode(...octets)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deBase64Url(texte) {
  const base64 = String(texte).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
}

/** Chiffre un texte pour le serveur : base64url(iv | chiffré). */
export async function chiffrer(cle, texte) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cle, encodeur.encode(texte)));
  const tout = new Uint8Array(iv.length + chiffre.length);
  tout.set(iv);
  tout.set(chiffre, iv.length);
  return enBase64Url(tout);
}

function normaliser(serveur) {
  return String(serveur || "").trim().replace(/\/+$/, "");
}

/** Un appel au serveur qui parle français quand il ne répond pas. */
async function demander(url, options) {
  try {
    return await fetch(url, options);
  } catch (erreur) {
    throw new Error("Serveur de rappels injoignable : vérifie l'adresse et la connexion.");
  }
}

/** Abonne l'appareil au serveur de rappels et rend le jeton qui l'identifie. */
export async function abonner(serveur) {
  const base = normaliser(serveur);
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") {
    throw new Error("Ce navigateur ne gère pas les notifications push.");
  }
  if (Notification.permission !== "granted") {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      throw new Error("Notifications refusées : autorise-les pour cette application, puis réessaie.");
    }
  }

  const reponseCle = await demander(`${base}/cle`, { cache: "no-store" });
  if (!reponseCle.ok) throw new Error("Serveur de rappels injoignable.");
  const { cle } = await reponseCle.json();

  const enregistrement = await navigator.serviceWorker.ready;
  let abonnement = await enregistrement.pushManager.getSubscription();
  if (!abonnement) {
    abonnement = await enregistrement.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: deBase64Url(cle)
    });
  }

  const reponse = await demander(`${base}/appareil`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ abonnement: abonnement.toJSON() })
  });
  const corps = await reponse.json().catch(() => ({}));
  if (!reponse.ok || !corps.jeton) throw new Error(corps.erreur || "Abonnement refusé par le serveur.");
  return corps.jeton;
}

/**
 * Horizon des premières versions du relais : une seule date plus lointaine y fait
 * refuser tout le programme, prises comprises.
 */
const HORIZON_COURT = 89 * 86400;

/**
 * Remplace le programme de rappels de l'appareil. Si le relais refuse les dates
 * lointaines, on renvoie les seules proches : les autres partiront à une
 * prochaine ouverture, une fois rapprochées.
 */
export async function envoyerProgramme(actif, liste) {
  const reponse = await deposerProgramme(actif, liste);
  if (reponse.status !== 400) return lireReponse(reponse);
  const limite = Math.floor(Date.now() / 1000) + HORIZON_COURT;
  const proches = liste.filter((rappel) => rappel.quand <= limite);
  return lireReponse(proches.length < liste.length ? await deposerProgramme(actif, proches) : reponse);
}

function deposerProgramme(actif, liste) {
  return demander(`${normaliser(actif.url)}/appareil/${actif.jeton}/rappels`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ liste })
  });
}

async function lireReponse(reponse) {
  const corps = await reponse.json().catch(() => ({}));
  if (reponse.status === 401 || reponse.status === 404 || reponse.status === 409) {
    const erreur = new Error(corps.erreur || "Appareil inconnu du serveur.");
    erreur.appareilOublie = true;
    throw erreur;
  }
  if (!reponse.ok) throw new Error(corps.erreur || "Programme refusé par le serveur.");
  return corps;
}

/** Désabonne l'appareil et efface ses rappels côté serveur. */
export async function retirerAppareil(actif) {
  await demander(`${normaliser(actif.url)}/appareil/${actif.jeton}/desabonner`, { method: "POST" }).catch(() => {});
}
