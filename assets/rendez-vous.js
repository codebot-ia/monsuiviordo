/**
 * rendez-vous.js — fonctions pures du suivi des visites médicales régulières.
 *
 * Un suivi = une spécialité et un praticien. L'intervalle entre deux visites et
 * l'avance pour chercher se règlent par spécialité ; un suivi peut avoir les
 * siens (`frequence`). Rien n'est lu sur les plateformes de réservation.
 */
import { ajouterJours, aujourdHuiISO, creerId, versISO } from "./logique.js";

const FREQUENCE_DEFAUT = { mois: 12, avance: 1 };
/** Valeurs de départ, à ajuster par l'utilisateur : ce ne sont pas des recommandations médicales. */
const FREQUENCES_DEPART = {
  "Dentiste": { mois: 12, avance: 1 },
  "Dermatologue": { mois: 12, avance: 4 },
  "Médecin traitant": { mois: 12, avance: 1 },
  "Ophtalmologue": { mois: 24, avance: 6 }
};
export const MOIS_MAXIMUM = 120;

/**
 * Heure des rappels de recherche. Le relais ne garde qu'un rappel par instant :
 * elle doit rester différente de toutes celles des prises (HEURES_RAPPEL).
 */
export const HEURE_RECHERCHE = "10:15";

/* ------------------------------------------------------- lien de réservation */

const HOTES_DOCTOLIB = new Set(["doctolib.fr", "www.doctolib.fr"]);
const CATEGORIES_DOCTOLIB = new Map([
  ["centre-d-imagerie-medicale", "Centre d’imagerie médicale"],
  ["chirurgien-dentiste", "Dentiste"],
  ["dentiste", "Dentiste"],
  ["dermatologue", "Dermatologue"],
  ["medecin-generaliste", "Médecin traitant"],
  ["ophtalmologue", "Ophtalmologue"],
  ["radiologue", "Radiologue"]
]);
const CHEMIN_PROFIL = /^\/([\p{L}\p{N}-]+)\/([\p{L}\p{N}-]+)\/([\p{L}\p{N}-]+)\/?$/u;

function lireLien(texte) {
  try {
    const url = new URL(texte);
    if (url.protocol === "https:" && !url.username && !url.password) return url;
  } catch {
    return null;
  }
  return null;
}

function lireCheminDoctolib(url) {
  if (!HOTES_DOCTOLIB.has(url.hostname) || url.port) return null;
  try {
    return CHEMIN_PROFIL.exec(decodeURIComponent(url.pathname));
  } catch {
    return null;
  }
}

function nettoyerLien(url) {
  if (lireCheminDoctolib(url)) {
    url.search = "";
    url.hash = "";
  }
  return url.href;
}

function libellerSegment(segment) {
  return segment.replace(/-+/g, " ").replace(/(^|\s)\p{L}/gu, (debut) => debut.toLocaleUpperCase("fr"));
}

/** Vrai si le lien mène à Doctolib : seule plateforme dont on guide la liste d'attente. */
export function estDoctolib(lien) {
  const url = lireLien(lien);
  return Boolean(url && HOTES_DOCTOLIB.has(url.hostname));
}

/** Nom, ville et spécialité déduits de l'adresse d'un profil, sans l'ouvrir. */
export function extraireProfil(partage) {
  const adresse = String(partage).match(/https:\/\/[^\s<>"'«»]+/i)?.[0].replace(/[.,;:!?)}\]]+$/, "");
  const url = lireLien(adresse);
  if (!url) return null;
  const profil = lireCheminDoctolib(url);
  const lien = nettoyerLien(url);
  if (!profil) return { lien };
  const [, categorie, ville, nom] = profil;
  if (!CATEGORIES_DOCTOLIB.has(categorie) && /^(?:api|account|rendez-vous|patient|recherche|sante)$/.test(categorie)) return { lien };
  return { lien, nom: libellerSegment(nom), ville: libellerSegment(ville), specialite: CATEGORIES_DOCTOLIB.get(categorie) ?? libellerSegment(categorie) };
}

/* ------------------------------------------------------------- normalisation */

function limiterTexte(valeur, limite) {
  return typeof valeur === "string" ? valeur.trim().slice(0, limite) : "";
}

function bornerNombre(valeur, minimum, maximum, defaut) {
  const nombre = valeur === "" || valeur === null || valeur === undefined ? NaN : Number(valeur);
  return Number.isInteger(nombre) ? Math.min(maximum, Math.max(minimum, nombre)) : defaut;
}

export function verifierDate(valeur) {
  if (typeof valeur !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return "";
  const date = new Date(`${valeur}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === valeur ? valeur : "";
}

/** Intervalle et avance en mois ; on ne cherche jamais avant la visite précédente. */
export function normaliserFrequence(brut) {
  const mois = bornerNombre(brut?.mois, 1, MOIS_MAXIMUM, FREQUENCE_DEFAUT.mois);
  return { mois, avance: bornerNombre(brut?.avance, 0, mois, Math.min(FREQUENCE_DEFAUT.avance, mois)) };
}

function normaliserHistorique(brut) {
  const parDate = new Map();
  for (const visite of Array.isArray(brut) ? brut : []) {
    const date = verifierDate(typeof visite === "string" ? visite : visite?.date);
    if (date && !parDate.get(date)?.note) parDate.set(date, { date, note: limiterTexte(visite?.note, 200) });
  }
  return [...parDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function normaliserRendezVous(suivi) {
  // Premier brouillon : la date seule, dans « datePrevue ».
  const brut = suivi.rendezVous ?? { date: suivi.datePrevue };
  const date = verifierDate(brut.date);
  if (!date) return null;
  const heure = /^([01]\d|2[0-3]):[0-5]\d$/.test(brut.heure) ? brut.heure : "";
  return { date, heure, listeAttente: brut.listeAttente === true };
}

function normaliserSuivi(suivi, ids) {
  const nom = limiterTexte(suivi?.nom, 100);
  const specialite = limiterTexte(suivi?.specialite, 60);
  if (!nom && !specialite) return null;
  const lien = lireLien(limiterTexte(suivi.lien, 2048));
  const identifiant = limiterTexte(suivi.id, 64);
  const id = /^[\w-]+$/.test(identifiant) && !ids.has(identifiant) ? identifiant : creerId();
  ids.add(id);
  let frequence = suivi.frequence ? normaliserFrequence(suivi.frequence) : null;
  if (suivi.intervalleMois !== undefined) {
    // Premier brouillon : intervalle en mois et avance en jours, sur chaque fiche.
    frequence = normaliserFrequence({ mois: suivi.intervalleMois, avance: Math.round(Number(suivi.delaiJours) / 30) });
  }
  return {
    id, nom, specialite, ville: limiterTexte(suivi.ville, 80), lien: lien ? nettoyerLien(lien) : "",
    frequence, rendezVous: normaliserRendezVous(suivi), historique: normaliserHistorique(suivi.historique)
  };
}

const replier = (texte) => String(texte).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Données de l'onglet : `{ suivis, frequences }`. Accepte aussi la liste seule du premier brouillon. */
export function normaliserRegistre(brut) {
  const ids = new Set();
  const liste = Array.isArray(brut) ? brut : brut?.suivis;
  const suivis = (Array.isArray(liste) ? liste : []).map((suivi) => normaliserSuivi(suivi, ids)).filter(Boolean);
  const frequences = {};
  if (brut?.frequences && typeof brut.frequences === "object") {
    for (const [cle, valeur] of Object.entries(brut.frequences)) {
      const specialite = limiterTexte(cle, 60);
      if (specialite && valeur && typeof valeur === "object") definirFrequence(frequences, specialite, valeur);
    }
  }
  return { suivis, frequences };
}

/* --------------------------------------------------------------- fréquences */

/** Orthographe déjà connue d'une spécialité (« dermatologue » → « Dermatologue »). */
export function nommerSpecialite(saisie, connues) {
  const texte = limiterTexte(saisie, 60);
  return connues.find((nom) => replier(nom) === replier(texte)) ?? texte;
}

function definirFrequence(frequences, specialite, valeur) {
  Object.defineProperty(frequences, specialite, { value: normaliserFrequence(valeur), enumerable: true, configurable: true, writable: true });
}

/** Spécialités réglables : celles de départ, les réglées, et celles des suivis. */
export function listerSpecialites({ suivis, frequences }) {
  const noms = [];
  for (const nom of [...Object.keys(FREQUENCES_DEPART), ...Object.keys(frequences), ...suivis.map((suivi) => suivi.specialite)]) {
    if (nom && !noms.some((connu) => replier(connu) === replier(nom))) noms.push(nom);
  }
  return noms.sort((a, b) => a.localeCompare(b, "fr"));
}

export function frequenceDeSpecialite(frequences, specialite) {
  const trouver = (table) => Object.keys(table).find((nom) => replier(nom) === replier(specialite));
  const reglee = trouver(frequences);
  if (reglee) return frequences[reglee];
  return FREQUENCES_DEPART[trouver(FREQUENCES_DEPART)] ?? FREQUENCE_DEFAUT;
}

/** Copie des réglages où une spécialité prend de nouvelles valeurs. */
export function reglerSpecialite(frequences, specialite, valeur) {
  const copie = {};
  for (const [nom, ancienne] of Object.entries(frequences)) {
    if (replier(nom) !== replier(specialite)) definirFrequence(copie, nom, ancienne);
  }
  definirFrequence(copie, specialite, valeur);
  return copie;
}

/* ---------------------------------------------------------------- échéances */

export function ajouterMois(iso, mois) {
  const date = new Date(`${iso}T00:00:00Z`);
  const jour = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + mois + 1, 0);
  date.setUTCDate(Math.min(jour, date.getUTCDate()));
  return date.toISOString().slice(0, 10);
}

/**
 * Situation d'un suivi : groupe d'affichage (« chercher », « pris », « plus-tard »)
 * et dates clés. Sans visite connue, il n'y a pas d'échéance : on propose de
 * chercher tout de suite.
 */
export function situerSuivi(suivi, frequences = {}, aujourdhui = aujourdHuiISO()) {
  const { mois, avance } = suivi.frequence ?? frequenceDeSpecialite(frequences, suivi.specialite);
  const dernier = suivi.historique[0]?.date ?? "";
  const prochain = dernier ? ajouterMois(dernier, mois) : "";
  const chercher = prochain ? ajouterMois(prochain, -avance) : "";
  const groupe = suivi.rendezVous ? "pris" : !chercher || chercher <= aujourdhui ? "chercher" : "plus-tard";
  return { groupe, mois, avance, dernier, prochain, chercher, retard: groupe === "chercher" && Boolean(prochain) && prochain < aujourdhui };
}

/** Le rendez-vous pris rejoint l'historique, une fois son jour venu. */
export function terminerRendezVous(suivi, aujourdhui = aujourdHuiISO()) {
  if (!suivi.rendezVous || suivi.rendezVous.date > aujourdhui) return suivi;
  const historique = normaliserHistorique([...suivi.historique, { date: suivi.rendezVous.date, note: "" }]);
  return { ...suivi, rendezVous: null, historique };
}

/* ------------------------------------------------------------------ rappels */

export function nommerSuivi(suivi) {
  return suivi.specialite || suivi.nom;
}

/** « novembre 2027 » */
export function formaterMois(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}

/**
 * Rappels de recherche à venir : un par jour, même si plusieurs suivis tombent
 * ensemble. Un suivi déjà à chercher n'est plus rappelé, l'onglet le compte.
 */
export function prochainesRecherches({ suivis, frequences }, options = {}) {
  const depuisInstant = options.depuisInstant || new Date();
  const limite = ajouterJours(versISO(depuisInstant), options.jours ?? 1090);
  const parJour = new Map();
  for (const suivi of suivis) {
    const { chercher, prochain } = situerSuivi(suivi, frequences);
    if (suivi.rendezVous || !chercher || chercher > limite) continue;
    const instant = new Date(`${chercher}T${HEURE_RECHERCHE}:00`);
    if (instant <= depuisInstant) continue;
    if (!parJour.has(chercher)) parJour.set(chercher, { instant: Math.floor(instant.getTime() / 1000), jour: chercher, suivis: [] });
    parJour.get(chercher).suivis.push({ nom: nommerSuivi(suivi), prochain });
  }
  return [...parJour.values()].sort((a, b) => a.instant - b.instant).slice(0, options.maximum ?? 50);
}

export function texteRecherche({ suivis }) {
  if (suivis.length === 1) {
    return { titre: `${suivis[0].nom} : c'est le moment de chercher`, corps: `Visite à prévoir en ${formaterMois(suivis[0].prochain)}.` };
  }
  // Quatre noms au plus : le relais refuse les textes trop longs.
  const noms = suivis.slice(0, 4).map((suivi) => suivi.nom).join(" · ");
  return { titre: `${suivis.length} rendez-vous à chercher`, corps: suivis.length > 4 ? `${noms} · +${suivis.length - 4}` : noms };
}
