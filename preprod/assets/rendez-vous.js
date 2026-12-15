import { ajouterJours, aujourdHuiISO, creerId } from "./logique.js";

const HOTES_DOCTOLIB = new Set(["doctolib.fr", "www.doctolib.fr"]);
const CATEGORIES_DOCTOLIB = new Map([
  ["centre-d-imagerie-medicale", "Centre d’imagerie médicale"],
  ["chirurgien-dentiste", "Chirurgien-dentiste"],
  ["medecin-generaliste", "Médecin généraliste"],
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
  return segment.replace(/-+/g, " ").replace(/\b\p{L}/gu, (lettre) => lettre.toLocaleUpperCase("fr"));
}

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

function bornerNombre(valeur, minimum, maximum, defaut) {
  if (valeur === "" || valeur === null || valeur === undefined || !Number.isInteger(Number(valeur))) return defaut;
  return Math.min(maximum, Math.max(minimum, Number(valeur)));
}

function verifierDate(valeur) {
  if (typeof valeur !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return "";
  const date = new Date(`${valeur}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === valeur ? valeur : "";
}

function limiterTexte(valeur, limite) {
  return typeof valeur === "string" ? valeur.trim().slice(0, limite) : "";
}

export function normaliserSuivis(brut) {
  if (!Array.isArray(brut)) return [];
  const ids = new Set();
  return brut.flatMap((suivi) => {
    const nom = limiterTexte(suivi?.nom, 100);
    if (!nom) return [];
    const lien = lireLien(limiterTexte(suivi.lien, 2048));
    const identifiant = limiterTexte(suivi.id, 64);
    const id = /^[\w-]+$/.test(identifiant) && !ids.has(identifiant) ? identifiant : creerId();
    const dates = Array.isArray(suivi.historique) ? suivi.historique : [];
    const historique = [...new Set(dates.map(verifierDate).filter(Boolean))].sort().reverse();
    ids.add(id);
    return [{
      id, nom, ville: limiterTexte(suivi.ville, 80), specialite: limiterTexte(suivi.specialite, 100),
      lien: lien ? nettoyerLien(lien) : "",
      intervalleMois: bornerNombre(suivi.intervalleMois, 1, 120, 12),
      delaiJours: bornerNombre(suivi.delaiJours, 0, 365, 30),
      historique, datePrevue: verifierDate(suivi.datePrevue)
    }];
  });
}

function ajouterMois(iso, mois) {
  const date = new Date(`${iso}T00:00:00Z`);
  const jour = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + mois + 1, 0);
  date.setUTCDate(Math.min(jour, date.getUTCDate()));
  return date.toISOString().slice(0, 10);
}

export function situerSuivi(suivi, aujourdhui = aujourdHuiISO()) {
  const dernier = suivi.historique[0];
  const visite = dernier ? ajouterMois(dernier, suivi.intervalleMois) : "";
  const recherche = visite ? ajouterJours(visite, -suivi.delaiJours) : "";
  const groupe = suivi.datePrevue ? "pris" : !recherche || recherche <= aujourdhui ? "chercher" : "anticiper";
  return { groupe, visite, recherche };
}

export function terminerRendezVous(suivi, aujourdhui = aujourdHuiISO()) {
  if (!suivi.datePrevue || suivi.datePrevue > aujourdhui) return suivi;
  const historique = [...new Set([suivi.datePrevue, ...suivi.historique])].sort().reverse();
  return { ...suivi, datePrevue: "", historique };
}

export function creerRappelAgenda(suivi, jour, maintenant = new Date()) {
  const date = verifierDate(jour);
  if (!date) return "";
  const horodatage = maintenant.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const id = suivi.id.replace(/[^\w-]/g, "").slice(0, 48);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MonSuiviSante//Rappels personnels//FR",
    "BEGIN:VEVENT", `UID:${id}-${date}@monsuivisante.local`, `DTSTAMP:${horodatage}`,
    `DTSTART;VALUE=DATE:${date.replaceAll("-", "")}`, "SUMMARY:Penser à chercher un rendez-vous",
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT9H", "DESCRIPTION:Penser à chercher un rendez-vous",
    "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""
  ].join("\r\n");
}
