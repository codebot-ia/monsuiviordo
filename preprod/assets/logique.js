/**
 * logique.js — fonctions pures de MonSuiviSanté (aucun accès au DOM ni au stockage).
 * Toutes les dates « métier » sont des chaînes ISO locales : "AAAA-MM-JJ".
 */

export const MS_PAR_JOUR = 86400000;

/** Date d'aujourd'hui au format ISO local (pas UTC : évite le décalage d'un jour). */
export function aujourdHuiISO() {
  return versISO(new Date());
}

/** Convertit un objet Date en "AAAA-MM-JJ" en heure locale. */
export function versISO(date) {
  const deux = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${deux(date.getMonth() + 1)}-${deux(date.getDate())}`;
}

/** Convertit "AAAA-MM-JJ" en Date locale calée à midi (immunise contre les changements d'heure). */
export function depuisISO(iso) {
  const [annee, mois, jour] = String(iso).split("-").map(Number);
  return new Date(annee, mois - 1, jour, 12, 0, 0, 0);
}

/** Ajoute (ou retire) des jours à une date ISO. */
export function ajouterJours(iso, jours) {
  const date = depuisISO(iso);
  date.setDate(date.getDate() + Number(jours || 0));
  return versISO(date);
}

/** Vrai si le traitement n'a pas de date de fin : durée indéterminée, « à vie ». */
export function sansFin(medicament) {
  return Boolean(medicament && medicament.sansFin === true);
}

/** Durée d'un médicament en clair : « 7 jours », « 1 jour » ou « durée indéterminée ». */
export function libelleDuree(medicament) {
  if (sansFin(medicament)) return "durée indéterminée";
  const duree = Number(medicament && medicament.dureeJours) || 0;
  return duree > 0 ? `${duree} jour${duree > 1 ? "s" : ""}` : "durée à préciser";
}

/** Date de fin d'un médicament : début + durée - 1 (le jour du début compte comme jour 1). */
export function finMedicament(medicament) {
  if (!medicament || !medicament.debut || sansFin(medicament)) return null;
  const duree = Number(medicament.dureeJours);
  if (!Number.isFinite(duree) || duree < 1) return null;
  return ajouterJours(medicament.debut, duree - 1);
}

/** Date de fin d'une maladie : la plus tardive des fins de ses médicaments. */
export function finMaladie(maladie) {
  const medicaments = (maladie && maladie.medicaments) || [];
  const fins = medicaments.map(finMedicament).filter(Boolean).sort();
  return fins.length ? fins[fins.length - 1] : null;
}

/** Nombre de jours restants (jour de fin inclus). 0 ou moins = terminé. */
export function joursRestants(finISO, aujourdHui = aujourdHuiISO()) {
  if (!finISO) return null;
  const ecart = depuisISO(finISO) - depuisISO(aujourdHui);
  return Math.round(ecart / MS_PAR_JOUR) + 1;
}

/** État d'un médicament : "attente" (pas démarré), "en-cours" ou "termine". */
export function etatMedicament(medicament, aujourdHui = aujourdHuiISO()) {
  if (!medicament || !medicament.debut) return "attente";
  if (sansFin(medicament)) return "en-cours";
  const fin = finMedicament(medicament);
  if (!fin) return "attente";
  return joursRestants(fin, aujourdHui) > 0 ? "en-cours" : "termine";
}

/** État d'une maladie, déduit de ses médicaments. */
export function etatMaladie(maladie, aujourdHui = aujourdHuiISO()) {
  const medicaments = (maladie && maladie.medicaments) || [];
  if (!medicaments.length) return "vide";
  const etats = medicaments.map((m) => etatMedicament(m, aujourdHui));
  if (etats.includes("en-cours")) return "en-cours";
  if (etats.includes("attente")) return "attente";
  return "termine";
}

/** "2026-10-29" -> "29/10/2026". */
export function formaterDate(iso) {
  if (!iso) return "—";
  const [annee, mois, jour] = String(iso).split("-");
  if (!annee || !mois || !jour) return "—";
  return `${jour}/${mois}/${annee}`;
}

/** Libellé court des jours restants. */
export function libelleJours(nombre) {
  if (nombre === null || nombre === undefined) return "";
  if (nombre <= 0) return "terminé";
  if (nombre === 1) return "dernier jour";
  return `reste ${nombre} j`;
}

/** Identifiant unique, avec repli si crypto.randomUUID est absent. */
export function creerId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Structure de données initiale. */
export function donneesVides() {
  return { version: 1, maladies: [] };
}

function texteSur(valeur, longueurMax) {
  return String(valeur === null || valeur === undefined ? "" : valeur)
    .trim()
    .slice(0, longueurMax);
}

function borneDuree(valeur) {
  const duree = Number(valeur);
  if (!Number.isFinite(duree) || duree < 1) return 7;
  return Math.min(Math.round(duree), 365);
}

function jourValide(valeur) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(valeur)) ? String(valeur) : null;
}

function normaliserPause(pause) {
  const debut = pause && jourValide(pause.debut);
  if (!debut) return null;
  return { debut, fin: jourValide(pause.fin) };
}

/**
 * Nettoie des données lues (stockage local ou sauvegarde importée) :
 * champs attendus uniquement, types corrigés, ids uniques.
 */
export function normaliserDonnees(brut) {
  const donnees = donneesVides();
  const maladies = Array.isArray(brut && brut.maladies) ? brut.maladies : [];
  donnees.maladies = maladies
    .filter((maladie) => maladie && texteSur(maladie.nom, 80))
    .map((maladie) => {
      const medicaments = Array.isArray(maladie.medicaments) ? maladie.medicaments : [];
      return {
        id: texteSur(maladie.id, 64) || creerId(),
        nom: texteSur(maladie.nom, 80),
        creeLe: texteSur(maladie.creeLe, 40) || new Date().toISOString(),
        medicaments: medicaments
          .filter((medicament) => medicament && texteSur(medicament.nom, 80))
          .map((medicament) => {
            const debut = /^\d{4}-\d{2}-\d{2}$/.test(String(medicament.debut))
              ? String(medicament.debut)
              : null;
            return {
              id: texteSur(medicament.id, 64) || creerId(),
              nom: texteSur(medicament.nom, 80),
              posologie: texteSur(medicament.posologie, 120),
              dureeJours: borneDuree(medicament.dureeJours),
              sansFin: medicament.sansFin === true,
              debut,
              pause: normaliserPause(medicament.pause)
            };
          })
      };
    });
  return donnees;
}

/* ------------------------------------------------------------------ lecture d'ordonnance */

// Préfixe de liste numérotée (« 1) », « 2/ », « 1°) », « 3. ») que l'on
// rencontre sur les ordonnances hospitalières et les logiciels métier.
const MOTIF_NUMERO_LISTE = /^\(?\d{1,2}\s*[.)°\/]+\s*(?=[A-Za-zÀ-ÿ])/;

const MOTIF_FORME = /(comprim|g[ée]lul|cuill|pulv[ée]risation|sachet|goutte|bouff[ée]e|application|injection|suppositoire|ovule|dose|lavement|shampooin|solution|sirop|cr[eè]me|pommade|collyre|patch|transdermique|spray|gobelet|bouchon|dosette|rouleau|compresse)/i;
const MOTIF_RYTHME = /(matin|midi|apr[eè]s[- ]midi|soir|nuit|coucher|repas|par\s*[\/-]?\s*jour|\/\s*j|toutes?\s+les|\d+\s*fois|fois\s+par|heure|semaine|[x×]\s*\/?\s*j|si\s+douleur|en\s+cas\s+de)/i;
const MOTIF_EMBALLAGE = /\b(CPR|COMPR|GELULES?|GEL|G[EÉ]L|SUSP|SOLU?|SP|S\/S|TUBE|FL|AMP|BUV|EFF|LP|ZTV|NAS|PULV|SIROP|CR[EÈ]ME|POM|SUPPO|SACHET|COLLYRE|INJ|STICK|PDRE|DRAG|OVULE)\b/gi;
const MOTIF_BRUIT = /(ordonnance|pharmacie|pharmacien|docteur|m[ée]decin|membre|association|assurance|r[ée]glement|honoraires|ch[eè]que|accepte|conventionn|garde|ameli|https?|www\.|prescription|prescripteur|produits?|patient|titulaire|autorit[ée]|donn[ée]es|transmises|[ée]lectroniquement|droits|signature|cachet|merci|confiance|cordialement|conserver|posologie|notice|g[ée]n[ée]rique|substitu|rpps|\bam\b|t[ée]l\b|e-?mail|mail|\bdr\b|adresse|box|bo[îi]te|renouvel|date|apicrypt|code[- ]?barre|\bean\b|\blot\b|poids|taille|\bage\b|sexe|naissance|\bn[ée]\b|identification|structure|affection|exon[eé]rante|intercurrente|bizone|maladies?|\blien\s*:|you\s*tube)/i;
const MOTIF_ETIQUETTE = /^\s*(?:n[°o]\s*\.?\s*)?(rpps|adeli|finess|siret|siren|lot|am\b|ordre\s+des)|^\s*n[°o]\s*$/i;
const MOTIF_DEBUT_POSOLOGIE = /(?:\s+\d+\s*(?:à\s*\d+\s*)?(?:comprim|g[ée]lul|g[ée]l\b|cuill|pulv|sachet|goutte|dose|application|bouff[ée]e|injection|suppositoire|ovule|gobelet|bouchon|dosette|patch|cp\b|fois|cc\b|cl\b))|(?:\s+(?:matin|midi|soir|nuit|coucher)\b)/i;
// Premiers mots qui n'ouvrent jamais un nom de médicament : consignes d'une
// ordonnance tapée à la main (« Les prises devront être espacées… »), QSP.
const MOTS_SANS_NOM = /^(?:les?|la|des?|du|un|une|au|aux|ce|cette|ces|il|elle|on|se|ne|pas|plus|si|et|ou|pour|avec|sans|dans|sur|apres|apr[eè]s|avant|pendant|chaque|prendre|faire|laver|rincer|moucher|qsp|tel|que|qui|dont|jusqu|environ|maximum|minimum|nombre|patient|traitement)$/i;
// Dosage écrit en toutes lettres (« vingt-cinq microgrammes ») : fréquent sur
// les ordonnances de stupéfiants, jamais sur une ligne de bruit.
const MOTIF_DOSAGE_EN_MOTS = /\b(?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix[- ]sept|dix[- ]huit|dix[- ]neuf|vingt(?:[- ]\w+)?|trente|quarante|cinquante|soixante(?:[- ]\w+)?|cent)\s+(?:milligrammes?|microgrammes?|centigrammes?|grammes?|millilitres?|unit[ée]s?)\b/i;
// Mesure de dispositif / de pansement : « 25 mmx5m », « 20*20 ».
const MOTIF_MESURE = /\d\s*(?:mm|cm)|\d\s*[*x×]\s*\d/i;
// Ligne de conditionnement seule : « 1 flacon », « 1 boîte de 10 » (et non
// « 1 sachet le soir », qui est une posologie).
const MOTIF_CONDITIONNEMENT = /^[\s|"'\u201c\u201d\u201e\u00ab\u00bb]*\d+\s*(?:bo[iî]tes?|flacons?|tubes?|rouleaux?|sachets?|ampoules?|plaquettes?)[\s-]*?(?:de\s+\d+\s*)?$/i;
// Consigne administrative sans intérêt pour la posologie.
const MOTIF_CONSIGNE = /^[\s"'|-]*(?:[àa]\s*(?:d[ée]livrer|renouveler)|[àa]\s+renouveler|renouveler|nombre\s+de\s+produits)\b/i;

/** Un dosage pharmaceutique est-il présent (tolérance OCR sur 0/O, 1/I/l et G/6) ? */
function aUnDosage(ligne) {
  const t = String(ligne);
  return (
    /\d[\d\s.,]*[0-9OIL]{0,4}\s*(?:MG|M6|MGI|MCG|UI|µG|UG)\b/i.test(t) ||
    /\b(?:MG|M6|MGI|MCG|ML|UI)\s*\/\s*(?:ML|G|KG|HEURE)\b/i.test(t) ||
    /\b\d[\dOIL]{0,4}\s*(?:ML|CC|CL|G|KG)\b/i.test(t) ||
    /\d[\d\s.,]*\s*%/.test(t) ||
    MOTIF_DOSAGE_EN_MOTS.test(t)
  );
}

function compterEmballages(ligne) {
  const trouves = String(ligne).match(MOTIF_EMBALLAGE);
  return trouves ? trouves.length : 0;
}

function estLignePosologie(ligne) {
  const t = String(ligne);
  if (/^\d/.test(t) && MOTIF_FORME.test(t)) return true;
  return MOTIF_FORME.test(t) && MOTIF_RYTHME.test(t) && !aUnDosage(t);
}

/** Vrai si la ligne ressemble au nom commercial d'un médicament. */
function estNomDeMedicament(ligne, suivante) {
  // On juge sur le nom nettoyé : « … boîte de 8 » ou « … comprimé pelliculé »
  // en fin de ligne ne doivent pas faire passer un médicament pour du bruit.
  const t = nettoyerNom(ligne);
  if (t.length < 3 || t.length > 120) return false;
  // Un conditionnement seul (« tube », « flacon ») n'est jamais un médicament.
  if (/^(?:tubes?|flacons?|bo[iî]tes?|rouleaux?|sachets?|ampoules?|plaquettes?)$/i.test(t)) return false;
  if (MOTIF_BRUIT.test(t)) return false;
  // Posologie sur la même ligne sans dosage galénique dans le nom : une
  // ordonnance tapée à la main n'écrit ni « MG » ni « CPR ».
  const decoupe = separerNomEtPosologie(ligne);
  if (
    decoupe.reste &&
    nomPlausible(decoupe.nom) &&
    (MOTIF_RYTHME.test(decoupe.reste) || MOTIF_FORME.test(decoupe.reste) || aUnDosage(decoupe.reste))
  ) {
    return true;
  }
  if (estLignePosologie(t)) return false;
  // Un nom commence par un mot de lettres : écarte les codes-barres, les
  // numéros de lot, les dates et les lignes de chiffres.
  if (!/^[A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç]{3,}/.test(t)) return false;
  const lettres = (t.match(/[A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç]/g) || []).length;
  const chiffres = (t.match(/\d/g) || []).length;
  if (lettres < 4 || lettres <= chiffres) return false;
  if (aUnDosage(t) || compterEmballages(t) >= 2 || MOTIF_MESURE.test(t)) return true;
  // Nom seul en majuscules, le dosage figurant sur la ligne suivante.
  const enMajuscules = /^[A-ZÉÈÀÂÎÔÛÇ][A-ZÉÈÀÂÎÔÛÇ'’.\-\s]{2,45}$/.test(t);
  if (enMajuscules && suivante) {
    if (aUnDosage(suivante) || compterEmballages(suivante) > 0) return true;
  }
  // Nom d'une seule syllabe (« sebiprox », « lithioderm ») : c'est la ligne
  // du dessous qui porte la forme galénique et le rythme.
  if (motSeul(t) && suivante) {
    return aUnDosage(suivante) || compterEmballages(suivante) > 0 || MOTIF_MESURE.test(suivante) || estLignePosologie(suivante);
  }
  return false;
}

/** Un seul mot, sans chiffre (« DOLIPRANE », « sebiprox »). */
function motSeul(ligne) {
  return /^[A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç][A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç'’\-]{3,29}$/.test(ligne);
}

/**
 * Nettoie un nom de médicament : enlève les artefacts d'OCR en bord de ligne et
 * la fin de description (« …, comprimé pelliculé », « …, boîte de 30 ») qui
 * pollue les noms des ordonnances bizones.
 */
function nettoyerNom(nom) {
  return String(nom)
    .replace(/^[^A-Za-zÀ-ÿ0-9]+/, "")
    .replace(/,\s*(?:bo[iî]tes?|flacons?|tubes?|plaquettes?|sachets?|g[ée]lules?|comprim[ée]s?|poudre|solution|dispositif|sirop|cr[eè]mes?|pommades?|collyres?)(?=[\s,]|$).*$/i, "")
    .replace(/[\s|\\"'\u2018\u2019\u201A\u201B`]+$/, "")
    // Ponctuation et artefacts laissés en fin de ligne par l'OCR
    // (« ANXEMIL 200MG CPR 98 ,  ; »).
    .replace(/[,\s]+(?:jusqu['’]?[àa]|si|et|ou|à|a|de|du)$/i, "")
    .replace(/[\s,;:.!?|]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 90);
}

/** Vrai si le texte peut ouvrir un nom de médicament (et non une consigne). */
function nomPlausible(nom) {
  const t = nettoyerNom(nom);
  if (t.length < 3 || t.length > 60) return false;
  if (!/^[A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç]{2,}/.test(t)) return false;
  if (MOTIF_BRUIT.test(t)) return false;
  const mots = t.split(/\s+/);
  return mots.length <= 4 && !MOTS_SANS_NOM.test(mots[0]);
}

/** Sépare un nom collé à sa posologie par l'OCR ("NOM 200MG 2 comprimés matin et soir"). */
function separerNomEtPosologie(ligne) {
  const trouve = String(ligne).match(MOTIF_DEBUT_POSOLOGIE);
  if (!trouve || trouve.index === undefined || trouve.index < 3) return { nom: ligne, reste: "" };
  return { nom: ligne.slice(0, trouve.index).trim(), reste: ligne.slice(trouve.index).trim() };
}

const NOMBRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, quinze: 15, vingt: 20 };

function dureeEnJours(quantite, unite) {
  const nombre = NOMBRES[String(quantite).toLowerCase()] || parseInt(quantite, 10);
  if (!nombre || nombre < 1) return null;
  const u = String(unite).toLowerCase();
  let jours = nombre;
  if (u.startsWith("semaine")) jours = nombre * 7;
  else if (u.startsWith("mois")) jours = nombre * 30;
  return Math.min(jours, 365);
}

/** "pendant 1 mois" / "durée : 2 semaines" / "5 jours" -> nombre de jours. */
export function extraireDuree(texte) {
  const contenu = String(texte || "");
  const quantites = "(\\d{1,3}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt)";
  const unites = "(jours?|semaines?|mois)";
  const avecPreposition = contenu.match(new RegExp(`(?:pendant|durant|pour|sur|dur[ée]e\\s*:?)\\s*${quantites}\\s*${unites}`, "i"));
  if (avecPreposition) return dureeEnJours(avecPreposition[1], avecPreposition[2]);
  const simple = contenu.match(new RegExp(`${quantites}\\s*${unites}\\b`, "i"));
  if (simple) return dureeEnJours(simple[1], simple[2]);
  return null;
}

function nettoyerPosologie(texte) {
  return String(texte)
    .replace(/^[\s\-•*·|]+/, "")
    // Reliquat de conditionnement arraché au nom : « 5 sachets de 1 … ».
    .replace(/^\d+\s*(?:sachets?|bo[iî]tes?|flacons?|tubes?)\s+de\s+\d+\s*/i, "")
    .replace(/\s*(?:pendant|durant|pour)\s+(?:\d{1,3}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|quinze|vingt)\s*(?:jours?|semaines?|mois)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/([.;,])(?:\s*\1)+/g, "$1")
    .replace(/\s+([.;,])/g, "$1")
    .replace(/[.;,\s]+$/, "")
    .trim()
    .slice(0, 220);
}

/** Une ligne de détail est-elle du bruit (code-barres, numéros, total) ? */
function estLigneParasite(ligne) {
  const t = String(ligne).trim();
  if (!t) return true;
  if (MOTIF_BRUIT.test(t)) return true;
  if (MOTIF_CONDITIONNEMENT.test(t)) return true;
  if (MOTIF_CONSIGNE.test(t)) return true;
  if (/^[\d\s.,\-\/|:]+$/.test(t)) return true; // uniquement des chiffres
  const chiffres = (t.match(/\d/g) || []).length;
  const lettres = (t.match(/[A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç]/g) || []).length;
  if (chiffres > 0 && lettres < 4 && chiffres >= lettres) return true;
  // Mention isolée sans chiffre (cachet, paraphe, « John Somare ») : une vraie
  // phrase de posologie compte au moins trois mots.
  if (!/\d/.test(t) && t.split(/\s+/).length < 3 && !MOTIF_FORME.test(t)) return true;
  return false;
}

/** Valeur d'une étiquette administrative (RPPS, AM, lot…) collée à la ligne suivante ? */
function estValeurIdentifiant(ligne) {
  const t = String(ligne).trim();
  if (!t || t.length > 40) return false;
  if (estNomDeMedicament(t, "")) return false;
  if (estLignePosologie(t)) return false;
  return !aUnDosage(t) && compterEmballages(t) === 0;
}

/**
 * Analyse le texte d'une ordonnance et renvoie le motif éventuel ainsi que la
 * liste des médicaments détectés : [{ nom, posologie, dureeJours }].
 * Les valeurs sont des propositions : l'utilisateur les relit et les corrige.
 */
export function extraireOrdonnance(texte) {
  const resultat = { maladie: "", medicaments: [] };
  const contenu = String(texte || "")
    .replace(/\r/g, "")
    // L'OCR colle parfois le nombre et la forme galénique (« 1comprimé »).
    .replace(/(\d)(?=(?:comprim|g[ée]lul|cuill|sachet|goutte|dose|application|bouff[ée]e|injection|pulv[ée]risation|suppositoire|ovule|patch|gobelet|bouchon|dosette|rouleau|compresse|flacons?|tubes?|bo[iî]tes?))/gi, "$1 ");
  if (!contenu.trim()) return resultat;

  const motif = contenu.match(/(?:motif|diagnostic|indication)\s*:?\s*([A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç' \-]{3,60})/i);
  if (motif) {
    const candidat = motif[1].trim().replace(/\s{2,}/g, " ");
    if (candidat && !MOTIF_BRUIT.test(candidat)) resultat.maladie = candidat;
  }

  const lignes = contenu
    .split("\n")
    // Colonnes d'un même en-tête (« ANXEMIL … 98                    ,     ; ») :
    // au-delà de trois espaces, ce qui suit appartient à une autre colonne.
    .map((ligne) => ligne.replace(/\s{3,}.*$/, "").trim())
    .map((ligne) => ligne.replace(/\s+/g, " ").trim())
    // « … pendant 1 mois        À renouveler 2 fois » : la consigne est en fin
    // de ligne, elle ne fait pas partie de la posologie.
    .map((ligne) => ligne.replace(/(?:^|\s)[àa]\s+renouveler\b.*$/i, "").trim())
    // Ordonnances numérotées : « 1) », « 2/ », « 1°) », « 3. ».
    .map((ligne) => ligne.replace(MOTIF_NUMERO_LISTE, ""))
    .filter((ligne) => ligne.length > 1 && /[A-Za-zÉÈÀÂÎÔÛÇéèêàâîïôûç]/.test(ligne));

  const blocs = [];
  let bloc = null;
  let lignesAIgnorer = 0;
  lignes.forEach((ligne, index) => {
    if (lignesAIgnorer > 0) {
      lignesAIgnorer -= 1;
      return;
    }
    // « N° RPPS », « N° AM », « Lot »… : la valeur (nom, numéro) est sur la
    // ligne suivante, ce n'est jamais un médicament.
    if (MOTIF_ETIQUETTE.test(ligne)) {
      const suivante = lignes[index + 1] || "";
      if (!/\d{3,}/.test(ligne) && suivante && estValeurIdentifiant(suivante)) lignesAIgnorer = 1;
      return;
    }
    if (estNomDeMedicament(ligne, lignes[index + 1])) {
      if (bloc) blocs.push(bloc);
      const { nom, reste } = separerNomEtPosologie(ligne);
      bloc = { nom: nettoyerNom(nom), details: reste ? [reste] : [] };
    } else if (bloc && !estLigneParasite(ligne) && bloc.details.length < 6) {
      bloc.details.push(ligne);
    } else if (bloc) {
      // Ligne de bruit : la description du médicament s'arrête là, tout ce qui
      // suit (cachet, mentions légales, en-tête suivant) ne lui appartient pas.
      blocs.push(bloc);
      bloc = null;
    }
  });
  if (bloc) blocs.push(bloc);

  for (const element of blocs) {
    const texteBloc = [element.nom, ...element.details].join(" ");
    // Toute la description du médicament, y compris les lignes suivantes
    // (précautions, maximum par jour…), pas seulement la première.
    const description = element.details
      .filter((ligne, position) => element.details.indexOf(ligne) === position)
      .join(" ");
    resultat.medicaments.push({
      nom: nettoyerNom(element.nom).replace(/\s{2,}/g, " "),
      posologie: description ? nettoyerPosologie(description) : "",
      dureeJours: extraireDuree(texteBloc)
    });
  }

  // Repli : aucun nom reconnu, mais une posologie exploitable existe.
  if (!resultat.medicaments.length) {
    const posologie = lignes.find((ligne) => MOTIF_FORME.test(ligne) && MOTIF_RYTHME.test(ligne));
    if (posologie) {
      resultat.medicaments.push({ nom: "", posologie: nettoyerPosologie(posologie), dureeJours: extraireDuree(contenu) });
    }
  }

  const vus = new Set();
  resultat.medicaments = resultat.medicaments.filter((medicament) => {
    const cle = `${medicament.nom}|${medicament.posologie}`;
    if (vus.has(cle)) return false;
    vus.add(cle);
    return true;
  });

  return resultat;
}

/* ------------------------------------------------------------------ vue du jour */

/**
 * Moments de la journée reconnus dans une posologie, dans l'ordre de lecture.
 * « 2 comprimés matin et soir » donne deux prises, une le matin, une le soir.
 * « Avant le coucher » désigne le soir : la nuit ne vaut que si elle est nommée,
 * sinon une prise unique « le soir avant le coucher » apparaîtrait deux fois.
 */
const MOMENTS_PRISE = [
  { cle: "matin", libelle: "Matin", motif: /matin|r[ée]veil/i },
  { cle: "midi", libelle: "Midi", motif: /midi|d[ée]jeuner/i },
  { cle: "soir", libelle: "Soir", motif: /soir|d[îi]ner|\bcouchers?\b/i },
  { cle: "nuit", libelle: "Nuit", motif: /nuit/i },
  { cle: "journee", libelle: "Sans horaire", motif: null }
];

const ORDRE_MOMENTS = MOMENTS_PRISE.map((moment) => moment.cle);

const NOMBRES_LETTRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 };
const PRISES_MAX_JOUR = 6;
const EN_MOT = "\\d+|une?|deux|trois|quatre|cinq|six";
const MOTIF_FREQUENCE_ETENDUE = new RegExp(
  `\\b(${EN_MOT})\\s*(?:à|-)\\s*(${EN_MOT})\\s*(?:fois|prises?)\\s*(?:par|\\/)\\s*(?:jour|24\\s*h)`,
  "i"
);
const MOTIF_FREQUENCE = new RegExp(`\\b(${EN_MOT})\\s*(?:fois|prises?)\\s*(?:par|\\/)\\s*(?:jour|24\\s*h)`, "i");

function nombreAnnonce(brut) {
  const nombre = NOMBRES_LETTRES[String(brut || "").toLowerCase()] || Number.parseInt(brut, 10);
  return Number.isFinite(nombre) && nombre > 0 ? nombre : 1;
}

/**
 * Nombre de prises par jour annoncé par une posologie (« 2 fois par jour » vaut
 * deux, « 3 à 4 fois par jour » trois : on retient le bas de la fourchette).
 * Une dose unique de plusieurs unités (« 2 comprimés par jour ») reste une
 * seule prise.
 */
export function nombrePrisesParJour(posologie) {
  const texte = String(posologie || "");
  const etendue = texte.match(MOTIF_FREQUENCE_ETENDUE);
  if (etendue) {
    const bas = Math.min(nombreAnnonce(etendue[1]), nombreAnnonce(etendue[2]));
    return Math.min(bas, PRISES_MAX_JOUR);
  }
  const correspondance = texte.match(MOTIF_FREQUENCE);
  if (!correspondance) return 1;
  return Math.min(nombreAnnonce(correspondance[1]), PRISES_MAX_JOUR);
}

/** Moments nommés par une posologie, dans l'ordre de la journée (vide si aucun). */
export function momentsNommes(posologie) {
  const texte = String(posologie || "");
  return MOMENTS_PRISE.filter((moment) => moment.motif && moment.motif.test(texte)).map((moment) => moment.cle);
}

// Répartition retenue quand la posologie annonce des prises sans nommer leurs
// moments : deux prises matin et soir, trois matin, midi et soir.
const REPARTITION_MOMENTS = {
  2: ["matin", "soir"],
  3: ["matin", "midi", "soir"],
  4: ["matin", "midi", "soir", "nuit"]
};

/**
 * Moments de prise d'une posologie : ceux qu'elle nomme, sinon une répartition
 * du nombre de prises qu'elle annonce (« 3 fois par jour » donne matin, midi et
 * soir), sinon « journee ».
 */
export function momentsDePosologie(posologie) {
  const trouves = momentsNommes(posologie);
  if (trouves.length) return trouves;
  const annoncees = nombrePrisesParJour(posologie);
  return annoncees > 1 ? REPARTITION_MOMENTS[Math.min(annoncees, 4)].slice() : ["journee"];
}

const MOTIF_PAR_MOIS = /\bpar\s+mois\b|\btous\s+les\s+mois\b/i;
const MOTIF_FOIS_PAR_SEMAINE = /\b(\d+|une?|deux|trois|quatre|cinq|six)\s*(?:fois|prises?)\s*(?:par|\/)\s*semaine/i;
const MOTIF_PAR_SEMAINE = /\bpar\s+semaine\b/i;
const MOTIF_TOUTES_SEMAINES = /\btoutes?\s+les\s+(\d+|une?|deux|trois|quatre|cinq|six)\s+semaines/i;
const MOTIF_TOUS_JOURS = /\btous\s+les\s+(\d+|une?|deux|trois|quatre|cinq|six)\s+jours\b/i;

function nombreEnChiffres(brut) {
  const nombre = NOMBRES_LETTRES[String(brut || "").toLowerCase()] || Number.parseInt(brut, 10);
  return Number.isFinite(nombre) && nombre > 0 ? nombre : null;
}

/**
 * Cadence des prises annoncée par une posologie, quand elle n'est pas
 * quotidienne : « 1 ampoule par mois » donne une prise mensuelle, « 2 fois par
 * semaine » une prise tous les 3 jours. Rend null quand le texte ne parle que
 * de la journée, ou d'une durée (« pendant 1 mois » n'est pas une cadence).
 * La cadence se compte depuis le début du traitement, puis depuis chaque prise
 * faite en retard (voir `ancreCadence`).
 */
export function cadencePrises(posologie) {
  const texte = String(posologie || "");
  if (MOTIF_PAR_MOIS.test(texte)) return { periode: "mois" };
  const foisSemaine = texte.match(MOTIF_FOIS_PAR_SEMAINE);
  if (foisSemaine) {
    const nombre = nombreEnChiffres(foisSemaine[1]);
    if (nombre) return { jours: Math.max(1, Math.floor(7 / nombre)) };
  }
  if (MOTIF_PAR_SEMAINE.test(texte)) return { jours: 7 };
  const semaines = texte.match(MOTIF_TOUTES_SEMAINES);
  if (semaines) {
    const nombre = nombreEnChiffres(semaines[1]);
    if (nombre) return { jours: 7 * nombre };
  }
  const jours = texte.match(MOTIF_TOUS_JOURS);
  if (jours) {
    const nombre = nombreEnChiffres(jours[1]);
    if (nombre) return { jours: nombre };
  }
  return null;
}

/** Cadence en clair, pour l'aide de la saisie. */
export function libelleCadence(cadence) {
  if (!cadence) return "";
  if (cadence.periode === "mois") return "une fois par mois, le même jour du mois que le début";
  if (cadence.jours <= 1) return "tous les jours";
  return `tous les ${cadence.jours} jours à partir du début`;
}

/**
 * Vrai si une prise est due ce jour-là d'après la cadence de la posologie.
 * Une posologie quotidienne (ou sans cadence lisible) laisse passer tous les
 * jours ; une prise mensuelle tombe le même jour du mois que le début, et le
 * dernier jour des mois trop courts quand le début est un 29, 30 ou 31.
 */
export function priseDueLe(medicament, jour) {
  const cadence = cadencePrises(medicament && medicament.posologie);
  if (!cadence) return true;
  if (!jour || !medicament.debut || jour < medicament.debut) return false;
  if (cadence.periode === "mois") {
    const debut = depuisISO(medicament.debut);
    const date = depuisISO(jour);
    if (date.getDate() === debut.getDate()) return true;
    const finDeMois = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    return debut.getDate() > finDeMois && date.getDate() === finDeMois;
  }
  const ecart = Math.round((depuisISO(jour) - depuisISO(medicament.debut)) / MS_PAR_JOUR);
  return ecart >= 0 && ecart % cadence.jours === 0;
}


/** Jour de cadence qui suit `depuis` pour une cadence espacée. */
function prochaineCadence(cadence, depuis) {
  if (cadence.periode === "mois") {
    const date = depuisISO(depuis);
    const mois = new Date(date.getFullYear(), date.getMonth() + 1, 1);
    const fin = new Date(mois.getFullYear(), mois.getMonth() + 1, 0).getDate();
    return versISO(new Date(mois.getFullYear(), mois.getMonth(), Math.min(date.getDate(), fin)));
  }
  return ajouterJours(depuis, cadence.jours);
}

/**
 * Jours où la prise `cle` a été cochée, de `debut` inclus à `fin` exclu. Quand
 * le suivi sait les lister (`estFaite.jours(cle)`, triés), on s'en sert : le
 * calendrier va loin, et relire chaque jour depuis le début figerait l'écran.
 */
function joursDePrise(estFaite, cle, debut, fin) {
  if (typeof estFaite.jours === "function") {
    return estFaite.jours(cle).filter((jour) => jour >= debut && jour < fin);
  }
  const jours = [];
  for (let curseur = debut; curseur < fin; curseur = ajouterJours(curseur, 1)) {
    if (estFaite(curseur, cle)) jours.push(curseur);
  }
  return jours;
}

/**
 * Ancre de la cadence pour la prise `cle` au jour donné : une prise faite en
 * retard décale les suivantes d'autant, une prise cochée le jour même ne
 * décale rien avant le lendemain. Rend `{ ancre, suivante }` — le dernier jour
 * de cadence révolu et celui qui vient — ou null sans cadence espacée.
 * `estFaite(jour, cle)` lit le suivi des prises.
 */
export function ancreCadence(medicament, cle, jour, estFaite) {
  const cadence = cadencePrises(medicament && medicament.posologie);
  if (!cadence || !medicament.debut || !jour) return null;
  if (cadence.periode !== "mois" && cadence.jours <= 1) return null;
  if (jour < medicament.debut) return null;
  const faite = typeof estFaite === "function" ? estFaite : () => false;
  const prises = joursDePrise(faite, cle, medicament.debut, jour);
  let ancre = medicament.debut;
  let suivante = medicament.debut;
  let index = 0;
  while (suivante < jour) {
    while (index < prises.length && prises[index] < suivante) index += 1;
    const prise = index < prises.length ? prises[index] : null;
    if (prise) {
      ancre = prise;
      suivante = prochaineCadence(cadence, prise);
      index += 1;
    } else {
      ancre = suivante;
      suivante = prochaineCadence(cadence, suivante);
    }
  }
  return { ancre, suivante };
}

/**
 * Vrai si la prise est due ce jour-là, en tenant compte du décalage des prises
 * faites en retard. Sans cadence espacée, la prise est due tous les jours.
 */
export function priseDueLeSuivi(medicament, cle, jour, estFaite) {
  const cadence = cadencePrises(medicament && medicament.posologie);
  if (!cadence) return true;
  if (cadence.periode !== "mois" && cadence.jours <= 1) return true;
  const ancre = ancreCadence(medicament, cle, jour, estFaite);
  return Boolean(ancre) && ancre.suivante === jour;
}

/**
 * Prises d'une cadence espacée dont le jour est passé sans être cochées : elles
 * restent proposées chaque jour jusqu'à la suivante, puis disparaissent. Une
 * cadence quotidienne n'en produit jamais. `estFaite(jour, cle)` lit le suivi
 * des prises : une prise rattrapée un jour intermédiaire n'est plus en retard,
 * et cochée le jour même elle reste affichée comme faite. Une prise faite en
 * retard décale les suivantes, donc l'oubli reproposé est celui de l'ancre.
 */
export function prisesEnRetard(maladies, jour, estFaite) {
  const faite = typeof estFaite === "function" ? estFaite : () => false;
  const retards = [];
  (maladies || []).forEach((maladie) => {
    (maladie.medicaments || []).forEach((medicament) => {
      const cadence = cadencePrises(medicament.posologie);
      if (!cadence || !medicament.debut) return;
      if (cadence.periode !== "mois" && (!cadence.jours || cadence.jours <= 1)) return;
      if (!actifLe(medicament, jour)) return;
      momentsDePosologie(medicament.posologie).forEach((moment) => {
        const cle = `${medicament.id}|${moment}`;
        if (priseDueLeSuivi(medicament, cle, jour, faite)) return;
        const ancre = ancreCadence(medicament, cle, jour, faite);
        if (!ancre) return;
        const prevu = ancre.ancre;
        if (prevu >= jour || !actifLe(medicament, prevu)) return;
        for (let curseur = prevu; curseur < jour; curseur = ajouterJours(curseur, 1)) {
          if (faite(curseur, cle)) return;
        }
        retards.push({
          cle,
          moment,
          idMaladie: maladie.id,
          maladieNom: maladie.nom,
          idMedicament: medicament.id,
          nom: medicament.nom,
          posologie: medicament.posologie,
          jourPrevu: prevu
        });
      });
    });
  });
  return retards.sort((a, b) => ORDRE_MOMENTS.indexOf(a.moment) - ORDRE_MOMENTS.indexOf(b.moment));
}

/** « matin et soir », « matin, midi et soir ». */
export function momentsEnClair(moments) {
  const libelles = (moments || []).map((moment) => libelleMoment(moment).toLowerCase());
  if (libelles.length < 2) return libelles[0] || "";
  return `${libelles.slice(0, -1).join(", ")} et ${libelles[libelles.length - 1]}`;
}

/**
 * Écrit dans la posologie les moments choisis qui n'y figurent pas encore :
 * « 2 fois par jour » + matin et soir → « 2 fois par jour, matin et soir ».
 * Les moments déjà nommés sont laissés au texte ; un texte vide donne les
 * moments seuls.
 */
export function completerPosologie(posologie, moments) {
  const texte = String(posologie || "").trim();
  const nommes = momentsNommes(texte);
  const manquants = (moments || []).filter((moment) => ORDRE_MOMENTS.includes(moment) && !nommes.includes(moment));
  if (!manquants.length) return texte;
  const base = texte.replace(/[\s.,;:]+$/, "");
  const ajout = momentsEnClair(manquants);
  return base ? `${base}, ${ajout}` : ajout;
}

/** Libellé lisible d'un moment (« matin » → « Matin »). */
export function libelleMoment(moment) {
  const trouve = MOMENTS_PRISE.find((item) => item.cle === moment);
  return trouve ? trouve.libelle : "Sans horaire";
}

/**
 * Vrai si le médicament est en pause à cette date : il sort alors de la
 * timeline et des rappels, sans changer sa date de fin.
 */
export function enPause(medicament, jour = aujourdHuiISO()) {
  const pause = medicament && medicament.pause;
  if (!pause || !pause.debut) return false;
  if (jour < pause.debut) return false;
  return !pause.fin || jour <= pause.fin;
}

/**
 * Reprise après pause : les jours passés en pause s'ajoutent à la durée, sinon
 * le traitement perdrait les jours restants qu'il n'a pas pu prendre.
 */
export function reprendreApresPause(medicament, aujourdHui = aujourdHuiISO()) {
  if (!medicament || !medicament.pause || !medicament.pause.debut) return medicament;
  const dernierJour = medicament.pause.fin && medicament.pause.fin < aujourdHui ? medicament.pause.fin : ajouterJours(aujourdHui, -1);
  const perdus = Math.max(0, Math.round((depuisISO(dernierJour) - depuisISO(medicament.pause.debut)) / MS_PAR_JOUR) + 1);
  if (!sansFin(medicament)) medicament.dureeJours = borneDuree(Number(medicament.dureeJours) + perdus);
  medicament.pause = null;
  return medicament;
}

/** Vrai si le médicament est à prendre ce jour-là : de son début à sa fin, ou sans limite. */
export function actifLe(medicament, jour) {
  if (!medicament || !medicament.debut) return false;
  if (enPause(medicament, jour)) return false;
  if (sansFin(medicament)) return jour >= medicament.debut;
  const fin = finMedicament(medicament);
  if (!fin) return false;
  return jour >= medicament.debut && jour <= fin;
}

/** Ordre d'affichage des prises d'une journée : matin, midi, soir, nuit, sans horaire. */
export function trierPrises(prises) {
  return (prises || []).slice().sort((a, b) => ORDRE_MOMENTS.indexOf(a.moment) - ORDRE_MOMENTS.indexOf(b.moment));
}

/**
 * Prises d'une journée, toutes maladies confondues, triées par moment puis par
 * ordre d'apparition. Chaque prise porte sa clé stable (`idMedicament|moment`),
 * identique d'un jour à l'autre : le suivi des prises s'y accroche.
 */
export function prisesDuJour(maladies, jour, estFaite) {
  const faite = typeof estFaite === "function" ? estFaite : null;
  const prises = [];
  (maladies || []).forEach((maladie) => {
    (maladie.medicaments || []).forEach((medicament) => {
      if (!actifLe(medicament, jour)) return;
      momentsDePosologie(medicament.posologie).forEach((moment) => {
        const cle = `${medicament.id}|${moment}`;
        const due = faite ? priseDueLeSuivi(medicament, cle, jour, faite) : priseDueLe(medicament, jour);
        if (!due) return;
        prises.push({
          cle,
          moment,
          idMaladie: maladie.id,
          maladieNom: maladie.nom,
          idMedicament: medicament.id,
          nom: medicament.nom,
          posologie: medicament.posologie
        });
      });
    });
  });
  return trierPrises(prises);
}

/**
 * Première journée qui porte au moins une prise à partir de `depuis` : sert à
 * dire au patient quand revient une prise mensuelle ou espacée. Rend null
 * quand aucune prise n'est à venir dans l'horizon (traitements terminés).
 */
export function prochaineJourneeDePrise(maladies, depuis, estFaite, horizon = 62) {
  for (let ecart = 0; ecart <= horizon; ecart += 1) {
    const jour = ajouterJours(depuis, ecart);
    const prises = prisesDuJour(maladies, jour, estFaite);
    if (prises.length) return { jour, prises };
  }
  return null;
}

/** Lundi de la semaine d'un jour ISO. */
export function lundiDe(jour) {
  return ajouterJours(jour, -((depuisISO(jour).getDay() + 6) % 7));
}

/** Les 42 jours (six semaines, du lundi au dimanche) de la grille d'un mois ; `mois` va de 0 à 11. */
export function joursDuMois(annee, mois) {
  const premier = lundiDe(versISO(new Date(annee, mois, 1, 12)));
  return Array.from({ length: 42 }, (_, index) => ajouterJours(premier, index));
}

/**
 * Raccourcis du calendrier : dates à venir des traitements en cours (prochaine
 * prise d'une cadence espacée, fin), de la plus proche à la plus lointaine, puis
 * leurs débuts, du plus récent au plus ancien. Les médicaments qui partagent la
 * même date sont réunis. Rend `[{ type, jour, noms }]`.
 */
export function datesUtiles(maladies, aujourdHui = aujourdHuiISO(), estFaite, maximum = { avenir: 4, debuts: 2 }) {
  const dates = new Map();
  const noter = (type, jour, nom) => {
    const cle = `${type}|${jour}`;
    if (!dates.has(cle)) dates.set(cle, { type, jour, noms: [] });
    const { noms } = dates.get(cle);
    if (!noms.includes(nom)) noms.push(nom);
  };
  (maladies || []).forEach((maladie) => {
    (maladie.medicaments || []).forEach((medicament) => {
      if (etatMedicament(medicament, aujourdHui) !== "en-cours" || enPause(medicament, aujourdHui)) return;
      const cadence = cadencePrises(medicament.posologie);
      if (cadence && (cadence.periode === "mois" || cadence.jours > 1)) {
        const seul = [{ ...maladie, medicaments: [medicament] }];
        const prochaine = prochaineJourneeDePrise(seul, ajouterJours(aujourdHui, 1), estFaite, 100);
        if (prochaine) noter("prise", prochaine.jour, medicament.nom);
      }
      const fin = finMedicament(medicament);
      if (fin && fin > aujourdHui) noter("fin", fin, medicament.nom);
      if (medicament.debut < aujourdHui) noter("debut", medicament.debut, medicament.nom);
    });
  });
  const parJour = (a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0);
  const toutes = [...dates.values()].sort(parJour);
  return [
    ...toutes.filter((date) => date.type !== "debut").slice(0, maximum.avenir),
    ...toutes.filter((date) => date.type === "debut").reverse().slice(0, maximum.debuts)
  ];
}

/** Résumé textuel de l'état général, pour l'en-tête. */
export function resumer(donnees, aujourdHui = aujourdHuiISO()) {
  const maladies = (donnees && donnees.maladies) || [];
  if (!maladies.length) return "";
  const enCours = maladies.reduce(
    (total, maladie) => total + (maladie.medicaments || []).filter((medicament) => etatMedicament(medicament, aujourdHui) === "en-cours").length,
    0
  );
  const parties = [`${maladies.length} traitement${maladies.length > 1 ? "s" : ""}`];
  if (enCours) parties.push(`${enCours} médicament${enCours > 1 ? "s" : ""} en cours`);
  else parties.push("aucun médicament en cours");
  return parties.join(" · ");
}

/* ------------------------------------------------------- rappels de prise */

/**
 * Heure de rappel de chaque moment de prise. L'application ne connaît que des
 * moments ; ces heures fixes servent aux notifications et à rien d'autre.
 */
export const HEURES_RAPPEL = {
  matin: "08:00",
  midi: "12:30",
  soir: "19:30",
  nuit: "22:00",
  journee: "09:00"
};

/** Instant local d'un moment de prise pour un jour « AAAA-MM-JJ ». */
export function instantRappel(jour, moment) {
  const [heure, minute] = String(HEURES_RAPPEL[moment] || HEURES_RAPPEL.journee).split(":").map(Number);
  const [annee, mois, numero] = String(jour).split("-").map(Number);
  return new Date(annee, mois - 1, numero, heure, minute, 0, 0);
}

/** « 12:30 » → « 12 h 30 », « 08:00 » → « 8 h ». */
export function heureEnClair(moment) {
  const [heure, minute] = String(HEURES_RAPPEL[moment] || HEURES_RAPPEL.journee).split(":").map(Number);
  return minute ? `${heure} h ${minute}` : `${heure} h`;
}

/**
 * Texte d'une notification : le moment en titre, les noms en corps. La posologie
 * reste dans l'application — sur un écran verrouillé, elle ne tenait pas deux
 * lignes et noyait les noms sous des « 3 fois par jour » tronqués.
 */
export function texteRappel(moment, prises) {
  const titre = `${moment === "journee" ? "Prise du jour" : `Prise du ${String(libelleMoment(moment)).toLowerCase()}`} (${heureEnClair(moment)})`;
  const noms = (prises || []).map((prise) => String(prise.nom || "").trim()).filter(Boolean);
  const affiches = noms.slice(0, 4).join(" · ");
  const reste = noms.length - Math.min(noms.length, 4);
  return { titre, corps: reste > 0 ? `${affiches} · +${reste}` : affiches };
}

/**
 * Rappels à venir, un par moment de prise portant au moins un médicament encore
 * à prendre : c'est la liste que l'application envoie au serveur, qui n'en voit
 * que les instants et les blocs chiffrés. `depuisInstant` écarte les moments
 * déjà passés, `jours` borne la fenêtre — l'application la renvoie en entier à
 * chaque changement et à chaque ouverture.
 */
export function prochainsRappels(maladies, depuis, estFaite, options = {}) {
  const jours = options.jours ?? 14;
  const depuisInstant = options.depuisInstant || new Date();
  const maximum = options.maximum || 400;
  const faite = typeof estFaite === "function" ? estFaite : null;
  const rappels = [];
  for (let ecart = 0; ecart <= jours; ecart += 1) {
    const jour = ajouterJours(depuis, ecart);
    const parMoment = new Map();
    prisesDuJour(maladies, jour, estFaite).forEach((prise) => {
      if (faite && faite(jour, prise.cle)) return;
      if (!parMoment.has(prise.moment)) parMoment.set(prise.moment, []);
      parMoment.get(prise.moment).push({ nom: prise.nom, posologie: prise.posologie });
    });
    for (const [moment, prises] of parMoment) {
      const instant = instantRappel(jour, moment);
      if (instant.getTime() <= depuisInstant.getTime()) continue;
      rappels.push({ instant: Math.floor(instant.getTime() / 1000), jour, moment, prises });
    }
  }
  return rappels.sort((a, b) => a.instant - b.instant).slice(0, maximum);
}
