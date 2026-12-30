/**
 * app.js — MonSuiviSanté
 * Interface, stockage local (localStorage) et reconnaissance de texte locale (Tesseract.js).
 * Tout reste dans le navigateur ; seuls les rappels, si l'utilisateur les
 * active, partent chiffrés vers le relais.
 */
import {
  aujourdHuiISO,
  ajouterJours,
  depuisISO,
  finMedicament,
  finMaladie,
  sansFin,
  libelleDuree,
  joursRestants,
  etatMedicament,
  etatMaladie,
  formaterDate,
  libelleJours,
  creerId,
  donneesVides,
  normaliserDonnees,
  extraireOrdonnance,
  prisesDuJour,
  prisesEnRetard,
  trierPrises,
  libelleMoment,
  momentsNommes,
  momentsEnClair,
  momentsDePosologie,
  nombrePrisesParJour,
  cadencePrises,
  libelleCadence,
  extraireDuree,
  prochaineJourneeDePrise,
  completerPosologie,
  enPause,
  reprendreApresPause,
  resumer,
  prochainsRappels,
  texteRappel,
  datesUtiles
} from "./logique.js";
import { creerCalendrier, creerRuban, libelleJourAbrege, libelleJourComplet } from "./barre-jour.js";
import { SERVEUR_RAPPELS, abonner, chiffrer, cleChiffrement, envoyerProgramme, retirerAppareil } from "./rappels.js";
import { demarrerScan } from "./scan.js";
import { demanderCadrage } from "./cadrage.js";
import { prochainesRecherches, texteRecherche } from "./rendez-vous.js";
import { initialiserRendezVous } from "./vue-rendez-vous.js";
// Composants d'interface (icônes, boutons, pastilles, champs) : enregistre les
// éléments personnalisés utilisés dans le HTML et dans les rendus ci-dessous.
import "./composants.js";
import {
  versNiveauxDeGris,
  corrigerEclairage,
  etirerContraste,
  accentuerContours,
  binariser as binariserImage
} from "./traitement-image.js";

const CLE_STOCKAGE = "monsuiviordo.v1";
// Tout est servi par le site : aucune dépendance externe pour l'OCR.
const RACINE_OCR = new URL("./assets/ocr/", window.location.href).href;

const elements = {
  contenu: document.getElementById("contenu"),
  liste: document.getElementById("liste"),
  termines: document.getElementById("termines"),
  vide: document.getElementById("vide"),
  resume: document.getElementById("resume"),
  vueJour: document.getElementById("vue-jour"),
  vueRendezVous: document.getElementById("vue-rendez-vous"),
  jourTitre: document.getElementById("jour-titre"),
  jourDate: document.getElementById("jour-date"),
  jourDateAbregee: document.getElementById("jour-date-abregee"),
  jourCompte: document.getElementById("jour-compte"),
  jourAnnonce: document.getElementById("jour-annonce"),
  calendrier: document.getElementById("calendrier"),
  rubanJours: document.getElementById("ruban-jours"),
  jourCorps: document.getElementById("jour-corps"),
  boutonAujourdhui: document.getElementById("bouton-aujourdhui"),
  notifications: document.getElementById("notifications"),
  boutonImprimerTout: document.getElementById("bouton-imprimer-tout"),
  boutonNouvelleMaladie: document.getElementById("bouton-nouvelle-maladie"),
  boutonExporter: document.getElementById("bouton-exporter"),
  boutonImporter: document.getElementById("bouton-importer"),
  champImport: document.getElementById("champ-import"),
  boutonInstaller: document.getElementById("bouton-installer"),
  boutonApparence: document.getElementById("bouton-apparence"),
  boutonRappels: document.getElementById("bouton-rappels"),
  dialogueRappels: document.getElementById("dialogue-rappels"),
  formulaireRappels: document.getElementById("formulaire-rappels"),
  aideRappels: document.getElementById("aide-rappels"),
  invitationRappels: document.getElementById("rdv-rappels"),
  dialogueMaladie: document.getElementById("dialogue-maladie"),
  formulaireMaladie: document.getElementById("formulaire-maladie"),
  dialogueMedicament: document.getElementById("dialogue-medicament"),
  formulaireMedicament: document.getElementById("formulaire-medicament"),
  aideMoments: document.getElementById("aide-moments"),
  titreDialogueMedicament: document.getElementById("titre-dialogue-medicament"),
  impressionDate: document.getElementById("impression-date"),
  dialogueConfirmation: document.getElementById("dialogue-confirmation"),
  messageConfirmation: document.getElementById("message-confirmation"),
  boutonConfirmer: document.getElementById("bouton-confirmer"),
  champPhotoMaladie: document.getElementById("champ-photo-maladie"),
  champPhotoGalerie: document.getElementById("champ-photo-galerie"),
  dialogueAnalyse: document.getElementById("dialogue-analyse"),
  formulaireAnalyse: document.getElementById("formulaire-analyse"),
  listeAnalyse: document.getElementById("liste-analyse"),
  etatAnalyse: document.getElementById("etat-analyse"),
  detailsAnalyse: document.getElementById("details-analyse"),
  texteAnalyse: document.getElementById("texte-analyse"),
  boutonAjouterAnalyse: document.getElementById("bouton-ajouter-analyse")
};

let etat = charger();
let maladieCible = null; // id de la maladie en cours d'édition
let maladieRenommee = null; // id de la maladie dont on modifie le nom
let medicamentCible = null; // id du médicament en cours d'édition (null = ajout)
let dureeRegleeALaMain = false;
let invitationInstallation = null;
let chargementTesseract = null;
let suppressionArmee = null; // clé du bouton « Supprimer » déjà cliqué une fois
let minuteurSuppression = null;
const cartesOuvertes = new Set(); // maladies dépliées (repliées par défaut)
let terminesDeplies = false; // groupe « Terminés », replié à chaque ouverture
let glisser = null; // { carte, bouton, x, y, actif, minuteur }
let clicBloque = false; // vrai juste après un glisser, pour ne pas replier la carte

/* ------------------------------------------------------------------ utilitaires */

function echapper(texte) {
  const remplacements = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(texte === null || texte === undefined ? "" : texte).replace(/[&<>"']/g, (c) => remplacements[c]);
}

/**
 * Libellé d'un bouton : les boutons rendus par le composant <bouton-action>
 * gardent leur icône dans un span dédié, qu'il faut viser au lieu de réécrire
 * tout le contenu de la balise.
 */
function zoneLibelle(bouton) {
  return bouton.querySelector(".bouton__libelle") || bouton;
}

function lireLibelle(bouton) {
  return zoneLibelle(bouton).textContent.trim();
}

function definirLibelle(bouton, texte) {
  zoneLibelle(bouton).textContent = texte;
}

/** Titre d'un dialogue : le texte vit dans un span, à côté de l'icône. */
function definirTitreDialogue(titre, texte) {
  const zone = titre.querySelector(".dialogue__titre-texte");
  (zone || titre).textContent = texte;
}

function notifier(message, genre = "succes") {
  const bulle = document.createElement("p");
  bulle.className = `notification notification--${genre}`;
  const dessin = document.createElement("icone-tabler");
  dessin.setAttribute("nom", genre === "alerte" ? "alerte" : genre === "info" ? "info" : "succes");
  dessin.setAttribute("taille", "15");
  const texte = document.createElement("span");
  texte.textContent = message;
  bulle.append(dessin, texte);
  elements.notifications.appendChild(bulle);
  while (elements.notifications.children.length > 2) {
    elements.notifications.firstElementChild.remove();
  }
  window.setTimeout(() => bulle.remove(), 3400);
}

/**
 * Suppression en deux temps : le premier clic arme le bouton (« Certain ? »),
 * le second supprime. Sans second clic sous 4 s, le bouton reprend son libellé.
 */
function armerSuppression(bouton, cle) {
  desarmerSuppression();
  bouton.dataset.libelleInitiale = lireLibelle(bouton);
  definirLibelle(bouton, "Certain ?");
  bouton.classList.add("bouton--arme");
  suppressionArmee = cle;
  minuteurSuppression = window.setTimeout(() => {
    definirLibelle(bouton, bouton.dataset.libelleInitiale || "Supprimer");
    bouton.classList.remove("bouton--arme");
    suppressionArmee = null;
    minuteurSuppression = null;
  }, 4000);
}

function desarmerSuppression() {
  if (minuteurSuppression) {
    window.clearTimeout(minuteurSuppression);
    minuteurSuppression = null;
  }
  document.querySelectorAll(".bouton--arme").forEach((bouton) => {
    definirLibelle(bouton, bouton.dataset.libelleInitiale || "Supprimer");
    bouton.classList.remove("bouton--arme");
  });
  suppressionArmee = null;
}

/** Boîte de confirmation intégrée à l'application (remplace window.confirm). */
function demanderConfirmation(message, libelle = "Remplacer") {
  return new Promise((resoudre) => {
    elements.boutonConfirmer.textContent = libelle;
    elements.messageConfirmation.textContent = message;
    const surFermeture = () => {
      elements.dialogueConfirmation.removeEventListener("close", surFermeture);
      resoudre(elements.dialogueConfirmation.returnValue === "confirmer");
    };
    elements.dialogueConfirmation.addEventListener("close", surFermeture);
    elements.dialogueConfirmation.returnValue = "annuler";
    elements.dialogueConfirmation.showModal();
  });
}

/* ------------------------------------------------------------------ stockage */

function charger() {
  try {
    const brut = window.localStorage.getItem(CLE_STOCKAGE);
    if (!brut) return donneesVides();
    return normaliserDonnees(JSON.parse(brut));
  } catch (erreur) {
    console.warn("Lecture du stockage impossible", erreur);
    return donneesVides();
  }
}

function sauvegarder() {
  try {
    window.localStorage.setItem(CLE_STOCKAGE, JSON.stringify(etat));
  } catch (erreur) {
    console.warn("Écriture du stockage impossible", erreur);
    notifier("Enregistrement impossible : stockage plein ou désactivé.");
  }
  programmerSynchronisation();
}

function trouverMaladie(id) {
  return etat.maladies.find((maladie) => maladie.id === id) || null;
}

/* ------------------------------------------------------------------ rendu */

function rendre() {
  const aujourdHui = aujourdHuiISO();
  suppressionArmee = null;
  if (minuteurSuppression) {
    window.clearTimeout(minuteurSuppression);
    minuteurSuppression = null;
  }
  elements.liste.replaceChildren();
  elements.termines.replaceChildren();
  const enCours = [];
  const finis = [];
  for (const maladie of etat.maladies) {
    (etatMaladie(maladie, aujourdHui) === "termine" ? finis : enCours).push(maladie);
  }
  for (const maladie of enCours) {
    elements.liste.appendChild(construireCarte(maladie, aujourdHui));
  }
  if (finis.length) {
    const titre = document.createElement("h2");
    titre.className = "groupe__titre";
    const compte = document.createElement("span");
    compte.className = "groupe__compte";
    compte.textContent = String(finis.length);
    const chevron = document.createElement("icone-tabler");
    chevron.className = "groupe__chevron";
    chevron.setAttribute("nom", "chevron");
    chevron.setAttribute("taille", "16");
    const bascule = document.createElement("button");
    bascule.type = "button";
    bascule.className = "groupe__bascule";
    bascule.dataset.action = "basculer-termines";
    bascule.setAttribute("aria-expanded", String(terminesDeplies));
    bascule.setAttribute("aria-controls", "liste-termines");
    bascule.append("Terminés", compte, chevron);
    titre.append(bascule);
    const liste = document.createElement("div");
    liste.id = "liste-termines";
    liste.className = "liste";
    liste.hidden = !terminesDeplies;
    for (const maladie of finis) liste.appendChild(construireCarte(maladie, aujourdHui));
    elements.termines.append(titre, liste);
  }
  elements.resume.textContent = resumer(etat, aujourdHui);
  appliquerVue();
}

function appliquerVue() {
  const surJour = vue === "jour";
  const surRendezVous = vue === "rendez-vous";
  const aucunTraitement = etat.maladies.length === 0;
  elements.liste.hidden = vue !== "suivi" || aucunTraitement;
  elements.vueJour.hidden = !surJour || aucunTraitement;
  elements.vueRendezVous.hidden = !surRendezVous;
  elements.termines.hidden = vue !== "suivi" || !elements.termines.childElementCount;
  elements.vide.hidden = surRendezVous || !aucunTraitement;
  elements.resume.hidden = surRendezVous;
  document.querySelectorAll(".vues__bouton").forEach((bouton) => {
    bouton.setAttribute("aria-selected", String(bouton.dataset.vue === vue));
  });
  oublierBilans();
  if (surJour) rendreJour();
  else calendrier.fermer();
  if (surRendezVous) rendezVous.afficher();
}

function texteSousTitre(maladie, aujourdHui) {
  const fin = finMaladie(maladie);
  const medicaments = maladie.medicaments;
  const aVie = medicaments.some((medicament) => sansFin(medicament) && etatMedicament(medicament, aujourdHui) === "en-cours");
  if (!medicaments.length) {
    return `Aucun médicament<span class="ecran-seul"> : ajoutez-en un pour démarrer le suivi</span>`;
  }
  if (aVie) {
    return `<strong>Traitement à vie</strong><span class="ecran-seul"> · durée indéterminée</span>`;
  }
  if (!fin) {
    const nombre = medicaments.length;
    return `${nombre} médicament${nombre > 1 ? "s" : ""}<span class="ecran-seul"> · en attente de démarrage</span>`;
  }
  const restants = joursRestants(fin, aujourdHui);
  const detail = restants > 0 ? libelleJours(restants) : "terminé";
  return `<strong>Traitement jusqu'au ${formaterDate(fin)}</strong><span class="ecran-seul"> · ${echapper(detail)}</span>`;
}

function construireCarte(maladie, aujourdHui) {
  const article = document.createElement("article");
  const ouverte = cartesOuvertes.has(maladie.id);
  const nombre = maladie.medicaments.length;
  article.className = `carte ${ouverte ? "carte--ouverte" : "carte--repliee"}`;
  article.dataset.maladie = maladie.id;
  const lignes = maladie.medicaments.map((medicament) => construireLigneMedicament(medicament, aujourdHui)).join("");
  article.innerHTML = `
    <header class="carte__entete">
      <h2 class="carte__titre-ligne">
        <button type="button" class="carte__bascule" data-action="basculer-maladie"
                aria-expanded="${ouverte}" aria-controls="corps-${maladie.id}">
          <span class="carte__entete-texte">
            <span class="carte__titre">${echapper(maladie.nom)}</span>
            <span class="carte__sous-titre">${texteSousTitre(maladie, aujourdHui)}</span>
          </span>
          ${nombre ? `<span class="carte__compte" aria-hidden="true"><icone-tabler nom="pilule" taille="13"></icone-tabler>${nombre}</span>` : ""}
          <icone-tabler class="carte__poignee" nom="poignee" taille="16"></icone-tabler>
          <icone-tabler class="carte__chevron" nom="chevron" taille="16"></icone-tabler>
        </button>
      </h2>
      <bouton-action class="carte__editer" icone="crayon" variante="petit" action="modifier-maladie" libelle="Modifier"></bouton-action>
    </header>
    <div class="carte__corps" id="corps-${maladie.id}">
      <div class="carte__barre">
        <bouton-action icone="plus" variante="petit" action="ajouter-medicament" libelle="Médicament"></bouton-action>
        <bouton-action icone="scanner" variante="petit" action="scanner-ordonnance" libelle="Scanner"></bouton-action>
        <bouton-action icone="imprimer" variante="petit" action="imprimer-carte" libelle="Imprimer"></bouton-action>
        <bouton-action icone="corbeille" variante="petit danger" action="supprimer-maladie" libelle="Supprimer"></bouton-action>
      </div>
      ${nombre
        ? `<ul class="medicaments">${lignes}</ul>`
        : `<p class="carte__vide">Ajoutez les médicaments prescrits pour ce traitement.</p>`}
    </div>
  `;
  return article;
}

/**
 * Plaquette des jours : une case par jour jusqu'à deux semaines, puis quatorze
 * cases (une par fraction égale du traitement) pour les durées longues. Les
 * jours passés sont pleins, la case d'aujourd'hui est teintée, les autres
 * restent au filet. Une durée se lit comme une bande de plaquette.
 */
function plaquetteDesJours(medicament, aujourdHui, statut) {
  const duree = Number(medicament.dureeJours) || 0;
  const fin = finMedicament(medicament);
  if (!medicament.debut || !fin || !duree) return "";
  const restants = joursRestants(fin, aujourdHui);
  const ecoules = Math.min(duree, Math.max(0, duree - restants));
  const cases = Math.min(14, duree);
  const parCase = duree / cases;
  let contenu = "";
  for (let index = 0; index < cases; index += 1) {
    const debut = index * parCase;
    const finCase = debut + parCase;
    const etat = finCase <= ecoules ? "faite" : debut >= ecoules ? "a-venir" : "encours";
    contenu += `<span class="jours__case jours__case--${etat}"></span>`;
  }
  return `<div class="jours jours--${statut}" aria-hidden="true">${contenu}</div>`;
}

function construireLigneMedicament(medicament, aujourdHui) {
  const fin = finMedicament(medicament);
  const aVie = sansFin(medicament);
  const statut = etatMedicament(medicament, aujourdHui);
  const enPauseIci = enPause(medicament, aujourdHui);
  const restants = joursRestants(fin, aujourdHui);
  const libelles = { attente: "En attente", "en-cours": "En cours", termine: "Terminé" };
  const duree = libelleDuree(medicament);
  const dates = aVie && medicament.debut
    ? `<span class="medicament__plage">Depuis le ${formaterDate(medicament.debut)}</span> ·\u00a0<span class="medicament__duree">${duree}</span>`
    : medicament.debut && fin
    ? `<span class="medicament__plage">Du ${formaterDate(medicament.debut)} au ${formaterDate(fin)}</span>\u00a0·\u00a0<span class="medicament__duree">${duree}</span>`
    : `Durée prévue : <span class="medicament__duree">${duree}</span><span class="ecran-seul">\u00a0·\u00a0pas encore démarré</span>`;
  const boutonDebut = medicament.debut
    ? `<bouton-action icone="annuler" variante="petit" action="annuler-debut" libelle="Annuler"></bouton-action>`
    : `<bouton-action icone="demarrer" variante="petit principal" action="demarrer" libelle="Début"></bouton-action>`;
  const boutonPause = enPauseIci
    ? `<bouton-action icone="demarrer" variante="petit" action="reprendre-medicament" libelle="Reprendre"></bouton-action>`
    : statut === "en-cours"
    ? `<bouton-action icone="pause" variante="petit" action="mettre-en-pause" libelle="Pause"></bouton-action>`
    : "";
  // Le compte à rebours remplace « reste 3 j » dans la pastille : un chiffre
  // seul, aligné à droite sur toute la liste, lisible d'un coup d'œil.
  const compte = aVie && statut === "en-cours"
    ? `<div class="medicament__compte medicament__compte--libre"><span class="compte__nombre">∞</span><span class="compte__unite">sans fin</span></div>`
    : statut === "en-cours" && restants
    ? `<div class="medicament__compte"><span class="compte__nombre">${restants}</span><span class="compte__unite">${restants > 1 ? "jours restants" : "jour restant"}</span></div>`
    : "";

  return `
    <li class="medicament" data-medicament="${medicament.id}">
      <div class="medicament__tete">
        <div class="medicament__infos">
          <div class="medicament__ligne">
            <span class="medicament__nom">${echapper(medicament.nom)}</span>
            ${enPauseIci
              ? `<span class="pastille pastille--pause">En pause</span>`
              : `<pastille-statut statut="${statut}">${libelles[statut]}</pastille-statut>`}
          </div>
          ${medicament.posologie ? `<p class="medicament__posologie">${echapper(medicament.posologie)}</p>` : ""}
          <p class="medicament__dates">${dates}</p>
        </div>
        ${compte}
      </div>
      ${plaquetteDesJours(medicament, aujourdHui, statut)}
      <div class="medicament__actions">
        ${boutonDebut}
        ${boutonPause}
        <bouton-action icone="crayon" variante="petit" action="modifier-medicament" libelle="Modifier"></bouton-action>
        <bouton-action icone="corbeille" variante="petit danger" action="supprimer-medicament" libelle="Supprimer"></bouton-action>
      </div>
    </li>
  `;
}

/* ------------------------------------------------------------------ vue du jour */

const CLE_PRISES = "monsuiviordo.prises.v1";
const CLE_SUIVI_DEPUIS = "monsuiviordo.suivi-depuis.v1";
const JOURS_MEMOIRE = 365; // les cases cochées sont gardées un an
const ANCIENNE_MEMOIRE = 60; // jusqu'à la 1.23, elles étaient effacées au bout de 60 jours

let vue = "jour";
let jourAffiche = aujourdHuiISO();
let prisesCochees = chargerPrises();
let suiviDepuis = lireSuiviDepuis();

// Bilan de chaque jour affiché par le ruban et le calendrier. Vidé dès qu'un
// traitement ou une prise change ; changer de jour le réutilise.
const bilansJours = new Map();
const joursCoches = new Map(); // clé de prise -> jours cochés, triés

function oublierBilans() {
  bilansJours.clear();
  joursCoches.clear();
}

const ruban = creerRuban({ hote: elements.rubanJours, decrire: bilanDuJour, auRepos: signalerRetour });
const calendrier = creerCalendrier({
  hote: elements.calendrier,
  declencheur: elements.jourTitre,
  decrire: bilanDuJour,
  jourChoisi: () => jourAffiche,
  raccourcis: () => datesUtiles(etat.maladies, aujourdHuiISO(), priseFaiteLe)
});

function chargerPrises() {
  try {
    const brut = JSON.parse(window.localStorage.getItem(CLE_PRISES) || "{}");
    return brut && typeof brut === "object" && !Array.isArray(brut) ? brut : {};
  } catch (erreur) {
    console.warn("Lecture des prises impossible", erreur);
    return {};
  }
}

/**
 * Premier jour dont le suivi est complet sur cet appareil. Les versions
 * précédentes ont effacé les cases plus anciennes : sans ce repère, ces jours
 * passeraient pour des oublis.
 */
function lireSuiviDepuis() {
  const defaut = ajouterJours(aujourdHuiISO(), -ANCIENNE_MEMOIRE);
  try {
    const note = window.localStorage.getItem(CLE_SUIVI_DEPUIS);
    if (/^\d{4}-\d{2}-\d{2}$/.test(note || "")) return note;
    window.localStorage.setItem(CLE_SUIVI_DEPUIS, defaut);
  } catch (erreur) {
    console.warn("Repère du suivi non enregistré", erreur);
  }
  return defaut;
}

/** Premier jour dont les cases cochées sont encore gardées. */
function limiteMemoire() {
  return ajouterJours(aujourdHuiISO(), -JOURS_MEMOIRE);
}

function estJourISO(jour) {
  return typeof jour === "string" && /^\d{4}-\d{2}-\d{2}$/.test(jour) && ajouterJours(jour, 0) === jour;
}

function prisesConservees(historique) {
  const limite = limiteMemoire();
  const jours = Object.entries(historique).filter(([jour, prises]) =>
    jour >= limite && estJourISO(jour) && Array.isArray(prises)
  );
  return Object.fromEntries(jours.map(([jour, prises]) => [
    jour, [...new Set(prises.filter((cle) => typeof cle === "string" && cle.length > 0))]
  ]));
}

function sauvegarderPrises() {
  const limite = limiteMemoire();
  Object.keys(prisesCochees).forEach((jour) => {
    if (jour < limite) delete prisesCochees[jour];
  });
  try {
    window.localStorage.setItem(CLE_PRISES, JSON.stringify(prisesCochees));
  } catch (erreur) {
    console.warn("Enregistrement des prises impossible", erreur);
  }
  programmerSynchronisation();
}

/** Une prise est cochée si sa clé figure dans la liste du jour. */
function priseCochee(cle, jour) {
  const liste = prisesCochees[jour];
  return Array.isArray(liste) && liste.includes(cle);
}

function priseFaite(prise, jour = jourAffiche) {
  return priseCochee(prise.cle, jour);
}

/** Même lecture, dans l'ordre attendu par `prisesEnRetard` (jour, clé). */
function priseFaiteLe(jour, cle) {
  return priseCochee(cle, jour);
}

/** Jours où la prise est cochée, triés : évite de relire chaque jour depuis le début. */
priseFaiteLe.jours = (cle) => {
  if (!joursCoches.has(cle)) {
    joursCoches.set(cle, Object.keys(prisesCochees).filter((jour) => priseCochee(cle, jour)).sort());
  }
  return joursCoches.get(cle);
};

/** Prises d'un jour : nombre, faites, et `connu` faux quand leur suivi n'est pas gardé. */
function bilanDuJour(jour) {
  if (!bilansJours.has(jour)) {
    const aujourdHui = aujourdHuiISO();
    const prises = prisesDuJourEtRetards(etat.maladies, jour, aujourdHui);
    const faites = prises.filter((prise) => priseFaite(prise, jour)).length;
    bilansJours.set(jour, {
      total: prises.length,
      faites,
      connu: jour >= limiteMemoire() && (faites > 0 || jour >= suiviDepuis)
    });
  }
  return bilansJours.get(jour);
}

/** « Aujourd'hui » s'estompe quand il n'y a nulle part où revenir. */
function signalerRetour() {
  const aujourdHui = aujourdHuiISO();
  elements.boutonAujourdhui.toggleAttribute("data-ici", jourAffiche === aujourdHui && ruban.estVisible(aujourdHui));
}

function basculerPrise(cle) {
  if (jourAffiche < limiteMemoire()) {
    notifier("Les prises sont gardées un an : ce jour est trop ancien pour être coché.", "info");
    return;
  }
  const liste = Array.isArray(prisesCochees[jourAffiche]) ? prisesCochees[jourAffiche] : [];
  const desormais = liste.includes(cle) ? liste.filter((item) => item !== cle) : [...liste, cle];
  prisesCochees[jourAffiche] = desormais;
  if (!desormais.length) delete prisesCochees[jourAffiche];
  oublierBilans();
  sauvegarderPrises();
  rendreJour();
}

/** « lundi 24 novembre », première lettre en capitale. */
function libelleJourLong(jour) {
  const texte = depuisISO(jour).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Prises du jour, plus celles d'une cadence espacée restées en souffrance. */
function prisesDuJourEtRetards(maladies, jour, aujourdHui = aujourdHuiISO()) {
  const prises = prisesDuJour(maladies, jour, priseFaiteLe);
  if (jour > aujourdHui) return prises;
  return trierPrises([...prises, ...prisesEnRetard(maladies, jour, priseFaiteLe)]);
}

/** Message d'une journée sans prise : dit quand revient la suivante. */
function texteJourVide() {
  const vide = document.createElement("p");
  vide.className = "jour__vide";
  if (!etat.maladies.length) {
    vide.textContent = "Ajoutez un traitement et ses médicaments depuis la vue Traitements.";
    return vide;
  }
  const prochaine = prochaineJourneeDePrise(etat.maladies, jourAffiche, priseFaiteLe);
  if (!prochaine) {
    vide.textContent = "Aucune prise ce jour : aucun médicament démarré ne couvre cette date.";
    return vide;
  }
  const noms = [...new Set(prochaine.prises.map((prise) => prise.nom))];
  const jourLong = libelleJourLong(prochaine.jour);
  vide.textContent = `Aucune prise ce jour. Prochaine prise le ${jourLong.charAt(0).toLowerCase()}${jourLong.slice(1)} : ${noms.join(", ")}.`;
  return vide;
}

function rendreJour() {
  const aujourdHui = aujourdHuiISO();
  const prises = prisesDuJourEtRetards(etat.maladies, jourAffiche, aujourdHui);
  const { total, faites, connu } = bilanDuJour(jourAffiche);
  const pluriel = total > 1 ? "s" : "";
  let compte = "aucune prise";
  if (total) compte = connu ? `${faites} sur ${total} prise${pluriel}` : `${total} prise${pluriel} prévue${pluriel}`;
  const date = libelleJourComplet(jourAffiche);

  elements.jourDate.textContent = date;
  elements.jourDateAbregee.textContent = libelleJourAbrege(jourAffiche);
  elements.jourCompte.textContent = compte;
  elements.jourTitre.setAttribute("aria-label", `${date}, ${compte}, ouvrir le calendrier`);
  elements.jourAnnonce.textContent = `${date}, ${compte}`;

  ruban.actualiser(jourAffiche);
  signalerRetour();

  elements.jourCorps.replaceChildren();
  if (!prises.length) {
    elements.jourCorps.appendChild(texteJourVide());
    return;
  }

  const bandes = new Map();
  prises.forEach((prise) => {
    if (!bandes.has(prise.moment)) bandes.set(prise.moment, []);
    bandes.get(prise.moment).push(prise);
  });

  bandes.forEach((items, moment) => {
    const bande = document.createElement("section");
    bande.className = "bande";
    const faitesBande = items.filter((prise) => priseFaite(prise)).length;
    bande.innerHTML = `
      <p class="bande__moment">${echapper(libelleMoment(moment))}<span class="bande__compte">${faitesBande}/${items.length}</span></p>
    `;
    const liste = document.createElement("ul");
    liste.className = "bande__prises";
    items.forEach((prise) => liste.appendChild(construirePrise(prise)));
    bande.appendChild(liste);
    elements.jourCorps.appendChild(bande);
  });
}

function construirePrise(prise) {
  const item = document.createElement("li");
  const bouton = document.createElement("button");
  const faite = priseFaite(prise);
  const enRetard = Boolean(prise.jourPrevu);
  bouton.type = "button";
  bouton.className = `prise${faite ? " prise--prise" : ""}${enRetard && !faite ? " prise--retard" : ""}`;
  bouton.dataset.action = "basculer-prise";
  bouton.dataset.prise = prise.cle;
  bouton.setAttribute("aria-pressed", String(faite));
  const jourLong = enRetard ? libelleJourLong(prise.jourPrevu) : "";
  const annonceRetard = enRetard ? `Oubliée le ${jourLong.charAt(0).toLowerCase()}${jourLong.slice(1)}` : "";
  bouton.innerHTML = `
    <span class="prise__coche" aria-hidden="true"><icone-tabler nom="succes" taille="15"></icone-tabler></span>
    <span class="prise__texte">
      <span class="prise__nom">${echapper(prise.nom)}</span>
      <span class="prise__details">
        <span class="prise__maladie">${echapper(prise.maladieNom)}</span>
        ${annonceRetard ? `<span class="prise__retard"><icone-tabler nom="attente" taille="13"></icone-tabler>${annonceRetard}</span>` : ""}
        ${prise.posologie ? `<span class="prise__posologie">${echapper(prise.posologie)}</span>` : ""}
      </span>
    </span>
  `;
  item.appendChild(bouton);
  return item;
}

function changerVue(nouvelle) {
  if (!["suivi", "jour", "rendez-vous"].includes(nouvelle)) return;
  vue = nouvelle;
  appliquerVue();
}

/**
 * Amène l'utilisateur sur le traitement qu'il vient de créer : la vue
 * Traitements s'ouvre, la carte est dépliée, centrée et signalée quelques
 * secondes. Sans ça, un ajout lancé depuis la vue du jour laisse l'écran
 * inchangé et l'utilisateur croit que rien n'a été enregistré.
 */
function revelerTraitement(idMaladie, ligne = null) {
  cartesOuvertes.add(idMaladie);
  const maladie = trouverMaladie(idMaladie);
  if (maladie && etatMaladie(maladie, aujourdHuiISO()) === "termine") terminesDeplies = true;
  changerVue("suivi");
  rendre();
  const carte = elements.contenu.querySelector(`[data-maladie="${idMaladie}"]`);
  if (!carte) return;
  const cible = (ligne && carte.querySelector(`[data-medicament="${ligne}"]`)) || carte;
  cible.scrollIntoView({ block: "center", behavior: "smooth" });
  cible.classList.add("est-nouveau");
  window.setTimeout(() => cible.classList.remove("est-nouveau"), 2600);
  const bascule = carte.querySelector(".carte__bascule");
  if (bascule) bascule.focus({ preventScroll: true });
}

function changerJour(nouveau, options) {
  jourAffiche = nouveau;
  rendreJour();
  ruban.montrer(nouveau, options);
  signalerRetour();
}

/* ------------------------------------------------------------------ dialogues */

function ouvrirDialogueMaladie(idMaladie = null) {
  const maladie = idMaladie ? trouverMaladie(idMaladie) : null;
  maladieRenommee = maladie ? maladie.id : null;
  elements.formulaireMaladie.reset();
  const titre = elements.dialogueMaladie.querySelector("#titre-dialogue-maladie");
  definirTitreDialogue(titre, maladie ? "Modifier le traitement" : "Nouveau traitement");
  const valider = elements.formulaireMaladie.querySelector('bouton-action[type="submit"]');
  if (valider) valider.setAttribute("libelle", maladie ? "Enregistrer" : "Créer");
  if (maladie) elements.formulaireMaladie.elements.nom.value = maladie.nom;
  elements.dialogueMaladie.showModal();
  elements.dialogueMaladie.focus();
}

/* ------------------------------------------------------- moments de la saisie */

function casesMoments() {
  return Array.from(elements.formulaireMedicament.querySelectorAll('input[name="moment"]'));
}

function momentsCoches() {
  return casesMoments()
    .filter((coche) => coche.checked)
    .map((coche) => coche.value);
}

function posologieEnSaisie() {
  return elements.formulaireMedicament.elements.posologie.value;
}

/**
 * Aide des moments de prise, commune à la saisie et à l'aperçu d'analyse : dit
 * ce que la posologie nomme, combien elle annonce de prises, et la cadence ou
 * la durée qu'elle contient.
 */
function texteAideMoments(posologie, coches) {
  const duree = extraireDuree(posologie);
  const nommes = momentsNommes(posologie);
  const annoncees = nombrePrisesParJour(posologie);
  let aide = "";
  if (nommes.length) {
    aide = `Lus dans la posologie : ${momentsEnClair(nommes)}.`;
  } else if (annoncees > 1) {
    aide = coches.length
      ? `La posologie annonce ${annoncees} prises par jour : ${momentsEnClair(coches)}.`
      : `La posologie annonce ${annoncees} prises par jour : choisissez leurs moments.`;
  } else if (!coches.length) {
    aide = "Sans moment choisi, le médicament compte une prise « Sans horaire ».";
  }
  const cadence = cadencePrises(posologie);
  if (cadence) aide = `${aide ? `${aide} ` : ""}Cadence : ${libelleCadence(cadence)}.`;
  if (duree) aide = `${aide ? `${aide} ` : ""}Durée lue dans la posologie : ${duree} jours.`;
  return aide;
}

function majAideMoments() {
  elements.aideMoments.textContent = texteAideMoments(posologieEnSaisie(), momentsCoches());
}

function preparerMoments() {
  const nommes = momentsNommes(posologieEnSaisie());
  casesMoments().forEach((coche) => {
    coche.checked = nommes.includes(coche.value);
  });
  majAideMoments();
}

elements.formulaireMedicament.addEventListener("input", (evenement) => {
  if (evenement.target.name === "dureeJours") {
    dureeRegleeALaMain = true;
    return;
  }
  if (evenement.target.name !== "posologie") return;
  const nommes = momentsNommes(posologieEnSaisie());
  if (nommes.length) {
    casesMoments().forEach((coche) => {
      coche.checked = nommes.includes(coche.value);
    });
  }
  appliquerDureeLue();
  majAideMoments();
});

/**
 * « pendant 6 mois » écrit dans la posologie remplit la durée du traitement,
 * tant que la personne n'a pas réglé ce champ elle-même : la durée annoncée
 * dans le texte et le calendrier des prises ne divergent plus.
 */
function appliquerDureeLue() {
  if (dureeRegleeALaMain) return;
  const duree = extraireDuree(posologieEnSaisie());
  if (!duree) return;
  elements.formulaireMedicament.elements.dureeJours.value = duree;
}

elements.formulaireMedicament.addEventListener("change", (evenement) => {
  if (evenement.target.name === "sansFin") {
    appliquerDureeIndeterminee();
    return;
  }
  if (!evenement.target.matches('input[name="moment"]')) return;
  if (!evenement.target.checked && momentsNommes(posologieEnSaisie()).includes(evenement.target.value)) {
    evenement.target.checked = true;
    notifier(`« ${libelleMoment(evenement.target.value)} » est écrit dans la posologie : retirez-le du texte pour le changer.`, "info");
  }
  majAideMoments();
});

/** Un traitement sans fin n'a pas de durée : le champ laisse place au seul début. */
function appliquerDureeIndeterminee() {
  const liste = elements.formulaireMedicament.elements;
  const coche = Boolean(liste.sansFin && liste.sansFin.checked);
  const champDuree = elements.formulaireMedicament.querySelector('champ-formulaire[nom="dureeJours"]');
  if (champDuree) champDuree.hidden = coche;
  const duo = elements.formulaireMedicament.querySelector(".champ-duo");
  if (duo) duo.classList.toggle("champ-duo--seul", coche);
  const aide = elements.formulaireMedicament.querySelector("#aide-sans-fin");
  if (aide) aide.textContent = coche ? "Aucune date de fin calculée : le traitement reste en cours." : "";
}

function ouvrirDialogueMedicament(idMaladie, idMedicament) {
  const maladie = trouverMaladie(idMaladie);
  if (!maladie) return;
  maladieCible = idMaladie;
  medicamentCible = idMedicament || null;
  dureeRegleeALaMain = false;
  elements.formulaireMedicament.reset();

  if (medicamentCible) {
    const medicament = maladie.medicaments.find((m) => m.id === medicamentCible);
    if (!medicament) return;
    definirTitreDialogue(elements.titreDialogueMedicament, "Modifier le médicament");
    elements.formulaireMedicament.elements.nom.value = medicament.nom;
    elements.formulaireMedicament.elements.posologie.value = medicament.posologie || "";
    elements.formulaireMedicament.elements.dureeJours.value = medicament.dureeJours;
    elements.formulaireMedicament.elements.sansFin.checked = sansFin(medicament);
    elements.formulaireMedicament.elements.debut.value = medicament.debut || "";
  } else {
    definirTitreDialogue(elements.titreDialogueMedicament, "Nouveau médicament");
    elements.formulaireMedicament.elements.dureeJours.value = 7;
  }

  appliquerDureeIndeterminee();
  elements.dialogueMedicament.showModal();
  preparerMoments();
  elements.dialogueMedicament.focus();
}

/* ------------------------------------------------------------------ impression */

function reinitialiserImpression() {
  document.body.classList.remove("impression-unique");
  document.querySelectorAll(".carte--imprimee").forEach((carte) => carte.classList.remove("carte--imprimee"));
}

function imprimer(idMaladie) {
  reinitialiserImpression();
  let complement = "";
  if (idMaladie) {
    document.body.classList.add("impression-unique");
    const carte = elements.contenu.querySelector(`[data-maladie="${idMaladie}"]`);
    if (carte) carte.classList.add("carte--imprimee");
    const maladie = trouverMaladie(idMaladie);
    if (maladie) complement = ` · ${maladie.nom}`;
  }
  if (elements.impressionDate) {
    elements.impressionDate.textContent = `${complement} — document édité le ${formaterDate(aujourdHuiISO())}`;
  }
  window.addEventListener("afterprint", reinitialiserImpression, { once: true });
  window.setTimeout(() => window.print(), 60);
  window.setTimeout(reinitialiserImpression, 1500);
}

/* ------------------------------------------------------------------ sauvegardes */

function exporter() {
  const charge = {
    application: "MonSuiviSanté",
    version: 1,
    exporteLe: new Date().toISOString(),
    donnees: { ...etat, rendezVous: rendezVous.lire(), prisesCochees: prisesConservees(prisesCochees), suiviDepuis }
  };
  const blob = new Blob([JSON.stringify(charge, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = `monsuivisante-${aujourdHuiISO()}.json`;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  notifier("Sauvegarde téléchargée.");
}

async function importer(fichier) {
  try {
    const charge = JSON.parse(await fichier.text());
    const brut = charge?.donnees ?? charge;
    const donnees = normaliserDonnees(brut);
    const aDesRendezVous = Boolean(brut?.rendezVous) && typeof brut.rendezVous === "object";
    const aUnHistorique = Object.hasOwn(brut ?? {}, "prisesCochees");
    const historique = brut?.prisesCochees;
    if (aUnHistorique && (!historique || typeof historique !== "object" || Array.isArray(historique))) {
      notifier("L’historique des prises de cette sauvegarde est illisible.");
      return;
    }
    if (!donnees.maladies.length && !aDesRendezVous && !aUnHistorique) {
      notifier("Cette sauvegarde ne contient aucun traitement ni suivi de rendez-vous.");
      return;
    }
    const message = aDesRendezVous
      ? "Remplacer vos traitements et suivis de rendez-vous par ceux de la sauvegarde ?"
      : "Remplacer vos traitements par ceux de la sauvegarde ? Vos suivis de rendez-vous seront conservés.";
    const messagePrises = aUnHistorique
      ? "L’historique de vos prises sera aussi remplacé."
      : "L’historique de vos prises sera conservé.";
    const accord = await demanderConfirmation(`${message} ${messagePrises}`);
    if (!accord) return;
    if (aDesRendezVous && !rendezVous.restaurer(brut.rendezVous)) return;
    if (aUnHistorique) restaurerPrises(historique, brut.suiviDepuis);
    etat = donnees;
    sauvegarder();
    rendre();
    notifier("Sauvegarde restaurée.");
  } catch (erreur) {
    console.warn("Import impossible", erreur);
    notifier("Fichier illisible : sauvegarde au format JSON attendue.");
  }
}

function restaurerPrises(historique, repere) {
  const prises = prisesConservees(historique);
  const debutSuivi = estJourISO(repere) ? repere : ajouterJours(aujourdHuiISO(), -ANCIENNE_MEMOIRE);
  window.localStorage.setItem(CLE_PRISES, JSON.stringify(prises));
  window.localStorage.setItem(CLE_SUIVI_DEPUIS, debutSuivi);
  prisesCochees = prises;
  suiviDepuis = debutSuivi;
  oublierBilans();
}

/* ------------------------------------------------------------------ scan d'ordonnance */

function chargerTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!chargementTesseract) {
    chargementTesseract = new Promise((resoudre, rejeter) => {
      const script = document.createElement("script");
      script.src = `${RACINE_OCR}tesseract.min.js`;
      script.onload = () => (window.Tesseract ? resoudre(window.Tesseract) : rejeter(new Error("moteur absent")));
      script.onerror = () => rejeter(new Error("moteur de reconnaissance introuvable"));
      document.head.appendChild(script);
    });
  }
  return chargementTesseract;
}

/**
 * Prépare la photo avant OCR : mise à l'échelle, niveaux de gris, correction de
 * l'éclairage (ombres, lampe d'un côté), puis étirement du contraste.
 * « durcir » ajoute un seuillage adaptatif noir/blanc, réservé à la seconde
 * tentative : une photo bien exposée donne de meilleurs résultats en gris.
 */
async function preparerImage(fichier, { durcir = false } = {}) {
  try {
    const bitmap = await createImageBitmap(fichier);
    const largeurCible = Math.min(2200, Math.max(1400, bitmap.width));
    const echelle = largeurCible / bitmap.width;
    const canevas = document.createElement("canvas");
    canevas.width = Math.round(bitmap.width * echelle);
    canevas.height = Math.round(bitmap.height * echelle);
    const contexte = canevas.getContext("2d", { willReadFrequently: true });
    contexte.imageSmoothingQuality = "high";
    contexte.drawImage(bitmap, 0, 0, canevas.width, canevas.height);
    const image = contexte.getImageData(0, 0, canevas.width, canevas.height);
    versNiveauxDeGris(image);
    corrigerEclairage(image);
    etirerContraste(image);
    // Découpe agrandie (peu de pixels au départ) : un peu de netteté rend les
    // lettres plus franches pour Tesseract. Jamais sur une photo réduite.
    if (echelle > 1.15) accentuerContours(image, { force: 0.7 });
    if (durcir) binariserImage(image);
    contexte.putImageData(image, 0, 0);
    return canevas;
  } catch (erreur) {
    console.warn("Préparation de l'image impossible, photo brute utilisée", erreur);
    return fichier;
  }
}

// En dessous de ce nombre de lettres, la lecture est jugée trop pauvre pour
// être proposée : on retente sur une image noir/blanc.
const LETTRES_MINIMUM = 25;
// Message de progression courant : le moteur rappelle sa progression souvent.
let messageReconnaissance = "Reconnaissance en cours…";

function compterLettres(texte) {
  const lettres = String(texte || "").match(/\p{L}/gu);
  return lettres ? lettres.length : 0;
}

/** Crée le moteur Tesseract, paramétré pour une ordonnance (colonne unique). */
async function creerWorker(Tesseract) {
  const worker = await Tesseract.createWorker("fra", 1, {
    workerPath: `${RACINE_OCR}worker.min.js`,
    corePath: RACINE_OCR,
    langPath: `${RACINE_OCR}lang`,
    gzip: true,
    workerBlobURL: false,
    logger: (m) => {
      if (m.status === "recognizing text") {
        elements.etatAnalyse.textContent = `${messageReconnaissance} ${Math.round((m.progress || 0) * 100)} %`;
      }
    }
  });
  // Colonne unique de texte et espaces conservés : indispensable pour séparer
  // les noms de médicaments de leur posologie.
  await worker.setParameters({
    tessedit_pageseg_mode: "4",
    preserve_interword_spaces: "1"
  });
  return worker;
}

async function reconnaitre(worker, source, message) {
  messageReconnaissance = message;
  elements.etatAnalyse.textContent = message;
  const { data } = await worker.recognize(source);
  return (data && data.text ? data.text : "").trim();
}

/** Lance l'OCR locale sur une photo et renvoie le texte reconnu. */
async function lireTexte(fichier) {
  elements.etatAnalyse.textContent = "Préparation de l'image…";
  const premiere = await preparerImage(fichier);
  elements.etatAnalyse.textContent = "Chargement du moteur de reconnaissance (une seule fois)…";
  const Tesseract = await chargerTesseract();
  const worker = await creerWorker(Tesseract);
  try {
    const texte = await reconnaitre(worker, premiere, "Reconnaissance en cours…");
    if (compterLettres(texte) >= LETTRES_MINIMUM) return texte;
    // Photo difficile : seconde passe sur une image seuillée (noir/blanc).
    const renforcee = await preparerImage(fichier, { durcir: true });
    const texteRenforce = await reconnaitre(worker, renforcee, "Deuxième lecture, image renforcée…");
    return compterLettres(texteRenforce) > compterLettres(texte) ? texteRenforce : texte;
  } finally {
    await worker.terminate();
  }
}

/**
 * Photo prise ou choisie -> passage par l'écran de cadrage -> OCR.
 * « reprise » n'a de sens qu'après une prise de vue.
 */
async function cadrerPuisAnalyser(idMaladie, fichier, { reprise }) {
  if (!fichier) return;
  const choix = await demanderCadrage(fichier, { reprise });
  if (!choix) return;
  if (choix.recommencer) return "recommencer";
  scannerPourMaladie(idMaladie, choix.fichier);
}

/** Ouvre l'écran de capture, avec repli sur le sélecteur de fichier natif. */
async function lancerScan(idMaladie) {
  maladieCible = idMaladie;
  for (;;) {
    let capture;
    try {
      capture = await demarrerScan();
    } catch (erreur) {
      console.warn("Caméra indisponible, sélection de fichier", erreur);
      elements.champPhotoMaladie.click();
      return;
    }
    if (capture.type === "fichier") {
      elements.champPhotoGalerie.click();
      return;
    }
    if (capture.type !== "photo") return;
    const suite = await cadrerPuisAnalyser(idMaladie, capture.fichier, { reprise: true });
    if (suite !== "recommencer") return;
  }
}

/** Ouvre l'aperçu d'analyse, puis remplit les médicaments détectés pour relecture. */
async function scannerPourMaladie(idMaladie, fichier) {
  const maladie = trouverMaladie(idMaladie);
  if (!maladie) return;
  maladieCible = idMaladie;
  ouvrirAnalyse("Analyse de la photo en cours…");
  try {
    const texte = await lireTexte(fichier);
    if (!texte) {
      elements.etatAnalyse.textContent = "Aucun texte détecté : reprenez la photo avec plus de lumière, ou saisissez à la main.";
      ajouterLigneAnalyse({ nom: "", posologie: "", dureeJours: 7 });
      return;
    }
    remplirAnalyse(extraireOrdonnance(texte), texte);
  } catch (erreur) {
    console.warn("Analyse impossible", erreur);
    elements.etatAnalyse.textContent = "Reconnaissance indisponible sur ce navigateur. Saisissez les médicaments à la main.";
  }
}

function ouvrirAnalyse(messageAttente) {
  elements.listeAnalyse.replaceChildren();
  elements.detailsAnalyse.hidden = true;
  elements.detailsAnalyse.open = false;
  elements.texteAnalyse.textContent = "";
  elements.etatAnalyse.textContent = messageAttente || "";
  majBoutonAnalyse();
  if (!elements.dialogueAnalyse.open) elements.dialogueAnalyse.showModal();
}

const MOMENTS_ANALYSE = [
  ["matin", "Matin"],
  ["midi", "Midi"],
  ["soir", "Soir"],
  ["nuit", "Nuit"]
];

function casesMomentsAnalyse() {
  return MOMENTS_ANALYSE.map(
    ([cle, libelle]) =>
      `<label class="moment"><input type="checkbox" data-champ="moment" value="${cle}"><span class="moment__libelle">${libelle}</span></label>`
  ).join("");
}

function momentsLigneAnalyse(ligne) {
  return Array.from(ligne.querySelectorAll('[data-champ="moment"]'))
    .filter((coche) => coche.checked)
    .map((coche) => coche.value);
}

function majAideAnalyse(ligne) {
  const aide = ligne && ligne.querySelector('[data-champ="aideMoments"]');
  const posologie = ligne && ligne.querySelector('[data-champ="posologie"]');
  if (!aide || !posologie) return;
  aide.textContent = texteAideMoments(posologie.value, momentsLigneAnalyse(ligne));
}

/** Coche les moments lus ou annoncés par la posologie d'une ligne de l'aperçu. */
function synchroniserMomentsAnalyse(ligne) {
  if (!ligne) return;
  const posologie = ligne.querySelector('[data-champ="posologie"]');
  if (!posologie) return;
  const proposes = momentsDePosologie(posologie.value).filter((moment) => moment !== "journee");
  ligne.querySelectorAll('[data-champ="moment"]').forEach((coche) => {
    coche.checked = proposes.includes(coche.value);
  });
  majAideAnalyse(ligne);
}

/** Ajoute une ligne éditable (un médicament détecté) dans l'aperçu. */
function ajouterLigneAnalyse(valeurs) {
  const ligne = document.createElement("div");
  ligne.className = "ligne-analyse";
  ligne.innerHTML = `
    <label class="ligne-analyse__choix">
      <input type="checkbox" data-champ="retenir" checked aria-label="Ajouter ce médicament">
    </label>
    <div class="ligne-analyse__champs">
      <input class="champ__saisie" data-champ="nom" type="text" maxlength="80"
             placeholder="Médicament" aria-label="Médicament" value="${echapper(valeurs.nom || "")}">
      <textarea class="champ__saisie champ__saisie--zone" data-champ="posologie" rows="2" maxlength="220"
                placeholder="Posologie" aria-label="Posologie">${echapper(valeurs.posologie || "")}</textarea>
      <div class="ligne-analyse__moments" role="group" aria-label="Moments de prise">
        ${casesMomentsAnalyse()}
      </div>
      <span class="champ__aide" data-champ="aideMoments" aria-live="polite"></span>
      <div class="ligne-analyse__pied">
        <label class="ligne-analyse__a-vie">
          <input type="checkbox" data-champ="sansFin"${sansFin(valeurs) ? " checked" : ""}>
          <span>Traitement à vie</span>
        </label>
        <label class="ligne-analyse__duree">
          <span>Durée (jours)</span>
          <input class="champ__saisie" data-champ="dureeJours" type="number" min="1" max="365"
                 value="${Number(valeurs.dureeJours) > 0 ? Number(valeurs.dureeJours) : 7}" aria-label="Durée en jours">
        </label>
        <button type="button" class="bouton bouton--petit bouton--danger" data-retirer>
          <icone-tabler nom="corbeille" taille="16"></icone-tabler>
          <span class="bouton__libelle">Retirer</span>
        </button>
      </div>
    </div>`;
  elements.listeAnalyse.appendChild(ligne);
  appliquerDureeAnalyse(ligne);
  synchroniserMomentsAnalyse(ligne);
  majBoutonAnalyse();
  return ligne;
}

/** Ligne cochée « à vie » : la durée en jours n'a plus de sens, le champ s'efface. */
function appliquerDureeAnalyse(ligne) {
  if (!ligne) return;
  const aVie = ligne.querySelector('[data-champ="sansFin"]');
  const duree = ligne.querySelector(".ligne-analyse__duree");
  if (aVie && duree) duree.hidden = aVie.checked;
}

function majBoutonAnalyse() {
  const total = elements.listeAnalyse.querySelectorAll('.ligne-analyse input[data-champ="retenir"]:checked').length;
  elements.boutonAjouterAnalyse.disabled = total === 0;
  definirLibelle(elements.boutonAjouterAnalyse, total > 1 ? `Ajouter ${total} médicaments` : "Ajouter le médicament");
}

function remplirAnalyse(ordonnance, texte) {
  const medicaments = (ordonnance && ordonnance.medicaments) || [];
  if (!medicaments.length) {
    elements.etatAnalyse.textContent = "Aucun médicament reconnu : complétez la ligne ci-dessous à la main.";
    ajouterLigneAnalyse({ nom: "", posologie: "", dureeJours: 7 });
  } else {
    const nombre = medicaments.length;
    elements.etatAnalyse.textContent = `${nombre} médicament${nombre > 1 ? "s" : ""} détecté${nombre > 1 ? "s" : ""} — relisez avant d'ajouter.`;
    medicaments.forEach((medicament) => ajouterLigneAnalyse(medicament));
  }
  if (texte) {
    elements.texteAnalyse.textContent = texte;
    elements.detailsAnalyse.hidden = false;
  }
  if (elements.dialogueAnalyse.open) {
    elements.dialogueAnalyse.scrollTop = 0;
  }
}

/* ------------------------------------------------------------------ événements */

elements.boutonNouvelleMaladie.addEventListener("click", () => ouvrirDialogueMaladie());
elements.boutonImprimerTout.addEventListener("click", () => imprimer(null));
elements.boutonExporter.addEventListener("click", exporter);
elements.boutonImporter.addEventListener("click", () => elements.champImport.click());
elements.champImport.addEventListener("change", () => {
  const fichier = elements.champImport.files && elements.champImport.files[0];
  elements.champImport.value = "";
  if (fichier) importer(fichier);
});

/* --------------------------------------------------------------- apparence */
/* Trois états : système (par défaut), clair, sombre. Le choix est mémorisé et
   le thème est posé avant le premier rendu par le script de la page. */

const CLE_APPARENCE = "monsuiviordo.apparence";
const APPARENCES = ["auto", "clair", "sombre"];
const LIBELLES_APPARENCE = { auto: "système", clair: "clair", sombre: "sombre" };

function appliquerApparence(choix) {
  const sombre = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const mode = choix === "auto" ? (sombre ? "sombre" : "clair") : choix;
  const racine = document.documentElement;
  racine.dataset.theme = mode;
  racine.dataset.apparence = choix;

  const bouton = elements.boutonApparence;
  if (!bouton) return;
  const nomIcone = mode === "sombre" ? "lune" : "soleil";
  const dessin = bouton.querySelector("icone-tabler");
  if (dessin) dessin.setAttribute("nom", nomIcone);
  const libelle = `Apparence : ${LIBELLES_APPARENCE[choix]}`;
  bouton.setAttribute("aria-label", libelle);
  bouton.title = libelle;
}

function apparenceCourante() {
  return document.documentElement.dataset.apparence || "auto";
}

if (elements.boutonApparence) {
  appliquerApparence(apparenceCourante());
  elements.boutonApparence.addEventListener("click", () => {
    const choix = APPARENCES[(APPARENCES.indexOf(apparenceCourante()) + 1) % APPARENCES.length];
    try {
      if (choix === "auto") window.localStorage.removeItem(CLE_APPARENCE);
      else window.localStorage.setItem(CLE_APPARENCE, choix);
    } catch (erreur) {
      // Stockage refusé : le choix vaut pour la session en cours.
    }
    appliquerApparence(choix);
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (apparenceCourante() === "auto") appliquerApparence("auto");
  });
}

document.addEventListener("click", (evenement) => {
  const action = evenement.target.closest("[data-action]");
  if (action && action.dataset.action === "nouvelle-maladie") ouvrirDialogueMaladie();
  if (action && action.dataset.action === "ouvrir-rappels") ouvrirDialogueRappels();
  const fermeture = evenement.target.closest("[data-fermer]");
  if (fermeture) {
    const dialogue = fermeture.closest("dialog");
    if (dialogue) dialogue.close();
  }
});

elements.formulaireMaladie.addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  const nom = elements.formulaireMaladie.elements.nom.value.trim();
  if (!nom) return;
  const maladie = maladieRenommee ? trouverMaladie(maladieRenommee) : null;
  if (maladie) {
    maladie.nom = nom;
    sauvegarder();
    rendre();
    elements.dialogueMaladie.close();
    notifier(`« ${nom} » modifié.`);
    return;
  }
  const creee = { id: creerId(), nom, creeLe: new Date().toISOString(), medicaments: [] };
  etat.maladies.unshift(creee);
  sauvegarder();
  elements.dialogueMaladie.close();
  revelerTraitement(creee.id);
  notifier(`« ${nom} » créé : ajoutez ses médicaments.`);
});

elements.formulaireMedicament.addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  const maladie = trouverMaladie(maladieCible);
  if (!maladie) return;
  cartesOuvertes.add(maladie.id);
  const formulaire = elements.formulaireMedicament.elements;
  const nom = formulaire.nom.value.trim();
  if (!nom) return;
  const duree = Math.min(Math.max(parseInt(formulaire.dureeJours.value, 10) || 1, 1), 365);
  const valeurs = {
    nom,
    posologie: completerPosologie(formulaire.posologie.value, momentsCoches()),
    dureeJours: duree,
    sansFin: Boolean(formulaire.sansFin && formulaire.sansFin.checked),
    debut: formulaire.debut.value || null
  };

  let ligneCreee = null;
  if (medicamentCible) {
    const medicament = maladie.medicaments.find((m) => m.id === medicamentCible);
    if (medicament) Object.assign(medicament, valeurs);
    notifier("Médicament modifié.");
  } else {
    ligneCreee = creerId();
    maladie.medicaments.push({ id: ligneCreee, ...valeurs });
    notifier(`« ${nom} » ajouté.`);
  }

  sauvegarder();
  elements.dialogueMedicament.close();
  if (ligneCreee) revelerTraitement(maladie.id, ligneCreee);
  else rendre();
});

/** Un champ fichier vient de rendre une image (photo prise ou galerie). */
function ecouterPhotoChoisie(champ) {
  if (!champ) return;
  champ.addEventListener("change", () => {
    const fichier = champ.files && champ.files[0];
    champ.value = "";
    if (fichier && maladieCible) cadrerPuisAnalyser(maladieCible, fichier, { reprise: false });
  });
}
ecouterPhotoChoisie(elements.champPhotoMaladie);
ecouterPhotoChoisie(elements.champPhotoGalerie);

elements.listeAnalyse.addEventListener("click", (evenement) => {
  const retirer = evenement.target.closest("[data-retirer]");
  if (!retirer) return;
  const ligne = retirer.closest(".ligne-analyse");
  if (ligne) ligne.remove();
  majBoutonAnalyse();
});

elements.listeAnalyse.addEventListener("input", (evenement) => {
  const ligne = evenement.target.closest(".ligne-analyse");
  const champDuree = ligne && ligne.querySelector('[data-champ="dureeJours"]');
  if (!champDuree) return;
  if (evenement.target.dataset.champ === "dureeJours") {
    champDuree.dataset.regleeALaMain = "oui";
    return;
  }
  if (evenement.target.dataset.champ !== "posologie") return;
  synchroniserMomentsAnalyse(ligne);
  if (champDuree.dataset.regleeALaMain) return;
  const duree = extraireDuree(evenement.target.value);
  if (duree) champDuree.value = duree;
});

elements.listeAnalyse.addEventListener("change", (evenement) => {
  const champ = evenement.target.dataset.champ;
  const ligne = evenement.target.closest(".ligne-analyse");
  if (champ === "sansFin") {
    appliquerDureeAnalyse(ligne);
    return;
  }
  if (champ === "moment") {
    const posologie = ligne.querySelector('[data-champ="posologie"]').value;
    if (!evenement.target.checked && momentsNommes(posologie).includes(evenement.target.value)) {
      evenement.target.checked = true;
      notifier(`« ${libelleMoment(evenement.target.value)} » est écrit dans la posologie : retirez-le du texte pour le changer.`, "info");
    }
    majAideAnalyse(ligne);
    return;
  }
  if (champ === "retenir") majBoutonAnalyse();
});

elements.formulaireAnalyse.addEventListener("submit", (evenement) => {
  evenement.preventDefault();
  const maladie = trouverMaladie(maladieCible);
  if (!maladie) return;
  cartesOuvertes.add(maladie.id);
  const ajouts = [];
  for (const ligne of elements.listeAnalyse.querySelectorAll(".ligne-analyse")) {
    const coche = ligne.querySelector('[data-champ="retenir"]').checked;
    const nom = ligne.querySelector('[data-champ="nom"]').value.trim();
    if (!coche || !nom) continue;
    const duree = parseInt(ligne.querySelector('[data-champ="dureeJours"]').value, 10);
    ajouts.push({
      id: creerId(),
      nom,
      posologie: completerPosologie(ligne.querySelector('[data-champ="posologie"]').value.trim(), momentsLigneAnalyse(ligne)),
      dureeJours: Math.min(Math.max(duree || 7, 1), 365),
      sansFin: ligne.querySelector('[data-champ="sansFin"]').checked,
      debut: null
    });
  }
  if (!ajouts.length) {
    notifier("Aucun médicament retenu : cochez une ligne et renseignez son nom.");
    return;
  }
  maladie.medicaments.push(...ajouts);
  sauvegarder();
  elements.dialogueAnalyse.close();
  revelerTraitement(maladie.id, ajouts.length === 1 ? ajouts[0].id : null);
  notifier(`${ajouts.length} médicament${ajouts.length > 1 ? "s" : ""} ajouté${ajouts.length > 1 ? "s" : ""}.`);
});

elements.contenu.addEventListener("click", (evenement) => {
  // Un glisser-déposer vient de se terminer : on n'ouvre pas la carte.
  if (clicBloque) {
    evenement.preventDefault();
    evenement.stopPropagation();
    return;
  }
  const bouton = evenement.target.closest("button[data-action]");
  if (!bouton) return;
  const carte = bouton.closest("[data-maladie]");
  const ligne = bouton.closest("[data-medicament]");
  const idMaladie = carte ? carte.dataset.maladie : null;
  const idMedicament = ligne ? ligne.dataset.medicament : null;

  switch (bouton.dataset.action) {
    case "basculer-maladie": {
      const article = bouton.closest(".carte");
      const id = article ? article.dataset.maladie : null;
      if (!id) break;
      if (cartesOuvertes.has(id)) cartesOuvertes.delete(id);
      else cartesOuvertes.add(id);
      const desormaisOuverte = cartesOuvertes.has(id);
      article.classList.toggle("carte--ouverte", desormaisOuverte);
      article.classList.toggle("carte--repliee", !desormaisOuverte);
      bouton.setAttribute("aria-expanded", String(desormaisOuverte));
      break;
    }

    case "basculer-termines":
      terminesDeplies = !terminesDeplies;
      bouton.setAttribute("aria-expanded", String(terminesDeplies));
      document.getElementById("liste-termines").hidden = !terminesDeplies;
      break;

    case "ajouter-medicament":
      if (idMaladie) cartesOuvertes.add(idMaladie);
      ouvrirDialogueMedicament(idMaladie, null);
      break;

    case "imprimer-carte":
      imprimer(idMaladie);
      break;

    case "scanner-ordonnance": {
      const maladie = trouverMaladie(idMaladie);
      if (!maladie) break;
      cartesOuvertes.add(idMaladie);
      lancerScan(idMaladie);
      break;
    }

    case "supprimer-maladie": {
      const maladie = trouverMaladie(idMaladie);
      if (!maladie) break;
      if (suppressionArmee !== `maladie:${idMaladie}`) {
        armerSuppression(bouton, `maladie:${idMaladie}`);
        break;
      }
      etat.maladies = etat.maladies.filter((m) => m.id !== idMaladie);
      sauvegarder();
      rendre();
      notifier("Traitement supprimé.");
      break;
    }

    case "demarrer": {
      const maladie = trouverMaladie(idMaladie);
      const medicament = maladie && maladie.medicaments.find((m) => m.id === idMedicament);
      if (!medicament) break;
      medicament.debut = aujourdHuiISO();
      sauvegarder();
      rendre();
      notifier(`Traitement démarré : fin le ${formaterDate(finMedicament(medicament))}.`);
      break;
    }

    case "annuler-debut": {
      const maladie = trouverMaladie(idMaladie);
      const medicament = maladie && maladie.medicaments.find((m) => m.id === idMedicament);
      if (!medicament) break;
      medicament.debut = null;
      sauvegarder();
      rendre();
      notifier("Début annulé : le médicament repasse en attente.");
      break;
    }

    case "modifier-medicament":
      ouvrirDialogueMedicament(idMaladie, idMedicament);
      break;

    case "mettre-en-pause": {
      const maladie = trouverMaladie(idMaladie);
      const medicament = maladie && maladie.medicaments.find((m) => m.id === idMedicament);
      if (!medicament) break;
      medicament.pause = { debut: aujourdHuiISO(), fin: null };
      sauvegarder();
      rendre();
      notifier(`« ${medicament.nom} » en pause : il sort de la timeline jusqu'à « Reprendre ».`);
      break;
    }

    case "reprendre-medicament": {
      const maladie = trouverMaladie(idMaladie);
      const medicament = maladie && maladie.medicaments.find((m) => m.id === idMedicament);
      if (!medicament) break;
      reprendreApresPause(medicament);
      sauvegarder();
      rendre();
      const fin = finMedicament(medicament);
      notifier(fin ? `« ${medicament.nom} » repris : fin le ${formaterDate(fin)}.` : `« ${medicament.nom} » repris.`);
      break;
    }

    case "modifier-maladie":
      if (idMaladie) ouvrirDialogueMaladie(idMaladie);
      break;

    case "supprimer-medicament": {
      const maladie = trouverMaladie(idMaladie);
      if (!maladie) break;
      const medicament = maladie.medicaments.find((m) => m.id === idMedicament);
      if (!medicament) break;
      if (suppressionArmee !== `medicament:${idMedicament}`) {
        armerSuppression(bouton, `medicament:${idMedicament}`);
        break;
      }
      maladie.medicaments = maladie.medicaments.filter((m) => m.id !== idMedicament);
      sauvegarder();
      rendre();
      notifier("Médicament supprimé.");
      break;
    }

    default:
      break;
  }
});

// Recalcule les compteurs au retour sur l'onglet (changement de jour).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") rendre();
});

/* ------------------------------------------------------- vue du jour : gestes */

document.addEventListener("click", (evenement) => {
  const bouton = evenement.target.closest("[data-action]");
  if (!bouton) return;
  const action = bouton.dataset.action;

  if (action === "vue") {
    changerVue(bouton.dataset.vue);
    return;
  }
  if (action === "basculer-prise") {
    basculerPrise(bouton.dataset.prise);
    return;
  }
  if (action === "jour-choisir") {
    if (!bouton.dataset.jour) return;
    if (calendrier.contient(bouton)) calendrier.fermer({ rendreFocus: true });
    changerJour(bouton.dataset.jour);
    return;
  }
  if (action === "calendrier") {
    calendrier.basculer();
    return;
  }
  if (action === "jour-precedent") changerJour(ajouterJours(jourAffiche, -1));
  else if (action === "jour-suivant") changerJour(ajouterJours(jourAffiche, 1));
  else if (action === "jour-aujourdhui") changerJour(aujourdHuiISO(), { centre: true });
});

// Installation en application (Android/Chrome) quand le navigateur le propose.
window.addEventListener("beforeinstallprompt", (evenement) => {
  evenement.preventDefault();
  invitationInstallation = evenement;
  elements.boutonInstaller.hidden = false;
});

elements.boutonInstaller.addEventListener("click", async () => {
  if (!invitationInstallation) return;
  invitationInstallation.prompt();
  await invitationInstallation.userChoice;
  invitationInstallation = null;
  elements.boutonInstaller.hidden = true;
});

// Service worker : fonctionne hors ligne après la première visite.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((erreur) => {
      console.warn("Service worker non enregistré", erreur);
    });
  });
}

/* ------------------------------------------------------------------ ordre des maladies */

// Appui long puis glisser pour réordonner les maladies.
const DELAI_APPUI = 350; // ms

function demarrerAppui(evenement) {
  if (evenement.button !== undefined && evenement.button !== 0) return;
  const bouton = evenement.target.closest(".carte__bascule");
  if (!bouton) return;
  const carte = bouton.closest("[data-maladie]");
  if (!carte || etat.maladies.length < 2) return;
  glisser = { carte, bouton, x: evenement.clientX, y: evenement.clientY, actif: false, deltaY: 0, decalage: 0 };
  glisser.minuteur = window.setTimeout(() => {
    if (!glisser) return;
    glisser.actif = true;
    carte.style.transition = "none";
    carte.classList.add("carte--glissee");
    document.body.classList.add("glisser-en-cours");
    if (navigator.vibrate) {
      try { navigator.vibrate(12); } catch (erreur) { /* sans importance */ }
    }
  }, DELAI_APPUI);
}

function annulerAppui() {
  if (!glisser) return;
  window.clearTimeout(glisser.minuteur);
  relacherCarte(glisser.carte, false);
  glisser = null;
}

/** Remet la carte à sa place (avec une petite transition si demandé). */
function relacherCarte(carte, animer) {
  if (!carte) return;
  carte.classList.remove("carte--glissee");
  document.body.classList.remove("glisser-en-cours");
  if (animer) {
    carte.style.transition = "transform .18s ease";
    carte.style.transform = "";
    window.setTimeout(() => {
      carte.style.transition = "";
      carte.style.transform = "";
    }, 220);
  } else {
    carte.style.transition = "";
    carte.style.transform = "";
  }
}

function appliquerTranslation() {
  if (!glisser) return;
  const translation = glisser.deltaY + glisser.decalage;
  glisser.carte.style.transform = `translateY(${Math.round(translation)}px)`;
}

/** Échange la carte glissée avec ses voisines quand elle les dépasse. */
function replacerSelonPosition() {
  const carte = glisser.carte;
  for (let garde = 0; garde < 15; garde += 1) {
    const rect = carte.getBoundingClientRect();
    const centre = rect.top + rect.height / 2;
    let bouge = false;

    const suivante = carte.nextElementSibling;
    if (suivante) {
      const r = suivante.getBoundingClientRect();
      if (centre > r.top + r.height / 2) {
        const avant = carte.offsetTop;
        elements.liste.insertBefore(carte, suivante.nextElementSibling);
        glisser.decalage += avant - carte.offsetTop;
        appliquerTranslation();
        bouge = true;
      }
    }
    if (!bouge) {
      const precedente = carte.previousElementSibling;
      if (precedente) {
        const r = precedente.getBoundingClientRect();
        if (centre < r.top + r.height / 2) {
          const avant = carte.offsetTop;
          elements.liste.insertBefore(carte, precedente);
          glisser.decalage += avant - carte.offsetTop;
          appliquerTranslation();
          bouge = true;
        }
      }
    }
    if (!bouge) break;
  }
}

function surDeplacement(evenement) {
  if (!glisser) return;
  if (!glisser.actif) {
    // Bouger avant la fin de l'appui = défilement ou clic normal.
    if (Math.hypot(evenement.clientX - glisser.x, evenement.clientY - glisser.y) > 10) annulerAppui();
    return;
  }
  evenement.preventDefault();
  glisser.deltaY = evenement.clientY - glisser.y;
  appliquerTranslation();
  replacerSelonPosition();

  // Défilement automatique près des bords, pour les longues listes.
  const marge = 80;
  if (evenement.clientY < marge) window.scrollBy(0, -14);
  else if (evenement.clientY > window.innerHeight - marge) window.scrollBy(0, 14);
}

function terminerAppui() {
  if (!glisser) return;
  window.clearTimeout(glisser.minuteur);
  const aGlisse = glisser.actif;
  const carte = glisser.carte;
  relacherCarte(carte, aGlisse);
  glisser = null;
  if (!aGlisse) return;

  const ordre = [...elements.contenu.querySelectorAll(".carte")].map((carte) => carte.dataset.maladie);
  etat.maladies.sort((a, b) => ordre.indexOf(a.id) - ordre.indexOf(b.id));
  sauvegarder();
  clicBloque = true;
  window.setTimeout(() => { clicBloque = false; }, 350);
  notifier("Ordre des traitements enregistré.");
}

elements.liste.addEventListener("pointerdown", demarrerAppui);
// Pendant le glisser seulement, on empêche la page de défiler ; sinon un
// simple appui sur l'en-tête continue de faire défiler normalement.
elements.liste.addEventListener("touchmove", (evenement) => {
  if (glisser && glisser.actif) evenement.preventDefault();
}, { passive: false });
elements.liste.addEventListener("contextmenu", (evenement) => {
  if (glisser && glisser.actif) evenement.preventDefault();
});
window.addEventListener("pointermove", surDeplacement, { passive: false });
window.addEventListener("pointerup", terminerAppui);
window.addEventListener("pointercancel", annulerAppui);
window.addEventListener("blur", annulerAppui);

// Quand le clavier mobile s'ouvre, on recentre le champ actif dans la fenêtre :
// sans ça, une fenêtre haute (aperçu de scan, formulaire) passe sous le clavier.
document.addEventListener("focusin", (evenement) => {
  const champ = evenement.target;
  if (!champ || !champ.matches("input, textarea, select")) return;
  const dialogue = champ.closest("dialog");
  if (!dialogue) return;
  window.setTimeout(() => {
    try {
      champ.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch (erreur) {
      champ.scrollIntoView();
    }
  }, 280);
});

// Préprod et maquette : le même code est publié dans /preprod/ et /maquette/ du
// site. Sans repère visuel, impossible de savoir quel build on a sous les yeux.
{
  const mention = document.getElementById("mention-preprod");
  if (mention) {
    const chemin = window.location.pathname;
    if (chemin.includes("/preprod")) {
      mention.textContent = " · préprod";
      mention.hidden = false;
    } else if (chemin.includes("/maquette")) {
      mention.textContent = " · maquette";
      mention.hidden = false;
    }
  }
}

/* ---------------------------------------------------------------- rappels */
/* Le programme est recalculé ici, chiffré avec la clé de l'appareil puis envoyé
   en entier au serveur : lui ne voit que des heures et des blocs opaques. */

const CLE_RAPPELS = "monsuiviordo.rappels";
let minuteurRappels = null;

function chargerRappels() {
  try {
    const brut = JSON.parse(window.localStorage.getItem(CLE_RAPPELS) || "null");
    if (!brut || typeof brut.jeton !== "string") return null;
    return { url: typeof brut.url === "string" && brut.url ? brut.url : SERVEUR_RAPPELS, jeton: brut.jeton };
  } catch (erreur) {
    return null;
  }
}

function memoriserRappels(valeur) {
  try {
    if (valeur) window.localStorage.setItem(CLE_RAPPELS, JSON.stringify(valeur));
    else window.localStorage.removeItem(CLE_RAPPELS);
  } catch (erreur) {
    // Stockage refusé : le réglage vaut pour la session en cours.
  }
}

function peindreBoutonRappels() {
  const bouton = elements.boutonRappels;
  if (!bouton) return;
  const actif = Boolean(chargerRappels());
  const libelle = actif ? "Rappels : activés" : "Rappels : désactivés";
  bouton.setAttribute("aria-label", libelle);
  bouton.title = libelle;
  bouton.toggleAttribute("data-actif", actif);
  elements.invitationRappels.hidden = actif;
}

async function synchroniserRappels() {
  const actif = chargerRappels();
  if (!actif) return;
  const cle = await cleChiffrement();
  const liste = [];
  for (const rappel of prochainsRappels(etat.maladies, aujourdHuiISO(), priseFaiteLe)) {
    liste.push({
      quand: rappel.instant,
      charge: await chiffrer(cle, JSON.stringify(texteRappel(rappel.moment, rappel.prises)))
    });
  }
  for (const recherche of prochainesRecherches(rendezVous.lire())) {
    liste.push({
      quand: recherche.instant,
      charge: await chiffrer(cle, JSON.stringify({ ...texteRecherche(recherche), vue: "rendez-vous" }))
    });
  }
  try {
    await envoyerProgramme(actif, liste);
  } catch (erreur) {
    if (!erreur.appareilOublie) throw erreur;
    // Le serveur ne connaît plus cet appareil : on se réabonne et on renvoie.
    const jeton = await abonner(actif.url);
    memoriserRappels({ url: actif.url, jeton });
    await envoyerProgramme({ url: actif.url, jeton }, liste);
  }
}

function programmerSynchronisation() {
  if (!chargerRappels()) return;
  window.clearTimeout(minuteurRappels);
  minuteurRappels = window.setTimeout(() => {
    synchroniserRappels().catch((erreur) => console.warn("Rappels non mis à jour", erreur));
  }, 1200);
}

function ouvrirDialogueRappels() {
  if (!elements.dialogueRappels) return;
  const actif = chargerRappels();
  elements.formulaireRappels.elements.actifs.checked = Boolean(actif);
  elements.aideRappels.textContent = actif
    ? "Actifs : l'application reprogramme les rappels à chaque changement."
    : "Aucune donnée de santé n'est envoyée : le texte est chiffré sur cet appareil.";
  elements.dialogueRappels.showModal();
}

if (elements.boutonRappels && elements.formulaireRappels) {
  peindreBoutonRappels();
  elements.boutonRappels.addEventListener("click", ouvrirDialogueRappels);

  elements.formulaireRappels.addEventListener("submit", async (evenement) => {
    evenement.preventDefault();
    const actifs = Boolean(elements.formulaireRappels.elements.actifs.checked);
    const serveur = SERVEUR_RAPPELS;
    const ancien = chargerRappels();

    if (!actifs) {
      memoriserRappels(null);
      peindreBoutonRappels();
      if (ancien) retirerAppareil(ancien).catch(() => {});
      elements.dialogueRappels.close();
      notifier("Rappels désactivés.");
      return;
    }

    elements.aideRappels.textContent = "Mise en route…";
    try {
      if (ancien && ancien.url !== serveur) await retirerAppareil(ancien).catch(() => {});
      const jeton = await abonner(serveur);
      memoriserRappels({ url: serveur, jeton });
      peindreBoutonRappels();
      await synchroniserRappels();
      elements.dialogueRappels.close();
      notifier("Rappels activés sur cet appareil.");
    } catch (erreur) {
      console.warn("Abonnement aux rappels impossible", erreur);
      elements.aideRappels.textContent = erreur.message || "Rappels indisponibles.";
    }
  });

  window.addEventListener("load", programmerSynchronisation);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") programmerSynchronisation();
  });
}

const rendezVous = initialiserRendezVous({
  vue: elements.vueRendezVous,
  onglet: document.getElementById("onglet-rendez-vous"),
  notifier,
  confirmer: demanderConfirmation,
  surChangement: programmerSynchronisation
});

/* Un rappel de rendez-vous ouvre son onglet : par l'adresse si l'application
   était fermée, par un message du service worker si elle l'était déjà. */
if (window.location.hash === "#rendez-vous") {
  vue = "rendez-vous";
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}
navigator.serviceWorker?.addEventListener("message", (evenement) => {
  if (evenement.data?.vue) changerVue(evenement.data.vue);
});

rendre();
