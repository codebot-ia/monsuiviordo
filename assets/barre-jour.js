/**
 * barre-jour.js — navigation de la vue du jour : ruban défilant et calendrier.
 *
 * Le ruban garde ses cases en place : toucher un jour le choisit sans rien
 * recentrer, seul un jour hors de l'écran fait défiler. Il porte quelques mois
 * autour d'une ancre et se reconstruit, sans bouger à l'écran, quand on approche
 * d'un bord : on peut donc défiler sans fin.
 *
 * Les cases du ruban, du calendrier et ses raccourcis portent
 * `data-action="jour-choisir"` et `data-jour` : c'est app.js qui change de jour.
 */
import { ajouterJours, aujourdHuiISO, depuisISO, joursDuMois, versISO } from "./logique.js";

const JOURS_COURTS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
const JOURS_SEMAINE = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"];
const PORTEE = 90; // jours construits de chaque côté de l'ancre
const MARGE = 21; // à cette distance d'un bord, le ruban se prolonge
const REPOS = 140; // ms sans défilement avant de considérer le ruban à l'arrêt

const capitale = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);
const formater = (jour, options) => depuisISO(jour).toLocaleDateString("fr-FR", options);
const autreAnnee = (jour) => jour.slice(0, 4) !== aujourdHuiISO().slice(0, 4);
const nomMois = (annee, mois, options = { month: "long" }) =>
  capitale(new Date(annee, mois, 1, 12).toLocaleDateString("fr-FR", options));

/** « Lundi 24 novembre », et l'année quand ce n'est pas celle en cours. */
export function libelleJourComplet(jour) {
  return capitale(formater(jour, { weekday: "long", day: "numeric", month: "long", year: autreAnnee(jour) ? "numeric" : undefined }));
}

/** « Lun. 24 nov. », ou « 24 nov. 2027 » pour une autre année : tient sur un téléphone. */
export function libelleJourAbrege(jour) {
  if (autreAnnee(jour)) return formater(jour, { day: "numeric", month: "short", year: "numeric" });
  return capitale(formater(jour, { weekday: "short", day: "numeric", month: "short" }));
}

/** « 24 nov. », et l'année quand ce n'est pas celle en cours. */
function libelleDate(jour) {
  return formater(jour, { day: "numeric", month: "short", year: autreAnnee(jour) ? "numeric" : undefined });
}

/* ------------------------------------------------------------------ case d'un jour */

function creerCase(jour, dansGrille) {
  const bouton = document.createElement("button");
  bouton.type = "button";
  bouton.className = "case-jour";
  bouton.dataset.action = "jour-choisir";
  bouton.dataset.jour = jour;
  if (!dansGrille) {
    const premier = jour.endsWith("-01");
    const lettre = document.createElement("span");
    lettre.className = `case-jour__lettre${premier ? " case-jour__lettre--mois" : ""}`;
    lettre.textContent = premier ? formater(jour, { month: "short" }) : JOURS_COURTS[depuisISO(jour).getDay()];
    bouton.append(lettre);
  }
  const nombre = document.createElement("span");
  nombre.className = "case-jour__nombre";
  nombre.textContent = String(Number(jour.slice(8, 10)));
  const jauge = document.createElement("span");
  jauge.className = "case-jour__jauge";
  jauge.setAttribute("aria-hidden", "true");
  jauge.append(document.createElement("span"));
  bouton.append(nombre, jauge);
  return bouton;
}

/** Met la case à jour sans la recréer : le focus et le défilement en cours survivent. */
function actualiserCase(bouton, { choisi, aujourdHui, decrire }) {
  const { jour } = bouton.dataset;
  const { total, faites, connu } = decrire(jour);
  const part = total && connu ? Math.round((faites / total) * 100) : 0;
  bouton.setAttribute("aria-pressed", String(jour === choisi));
  bouton.tabIndex = jour === choisi ? 0 : -1;
  if (jour === aujourdHui) bouton.setAttribute("aria-current", "date");
  else bouton.removeAttribute("aria-current");
  const date = formater(jour, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const prises = `${total} prise${total > 1 ? "s" : ""}`;
  bouton.setAttribute("aria-label", `${capitale(date)}, ${prises}${total && connu ? `, ${faites} faite${faites > 1 ? "s" : ""}` : ""}`);
  const jauge = bouton.lastElementChild;
  jauge.classList.toggle("case-jour__jauge--vide", !total || !connu);
  jauge.firstElementChild.style.width = `${part}%`;
}

/* ------------------------------------------------------------------ ruban */

/**
 * @param {object} options
 * @param {HTMLElement} options.hote liste qui défile
 * @param {(jour: string) => {total: number, faites: number, connu: boolean}} options.decrire
 * @param {() => void} options.auRepos appelée quand le défilement s'arrête
 */
export function creerRuban({ hote, decrire, auRepos }) {
  const cases = new Map();
  let choisi = aujourdHuiISO();
  let largeur = 0;
  let minuteur = null;
  let doigtPose = false;

  const actualiser = () => {
    const contexte = { choisi, aujourdHui: aujourdHuiISO(), decrire };
    cases.forEach((bouton) => actualiserCase(bouton, contexte));
    // Le jour choisi peut être resté loin derrière : une case du ruban doit
    // toujours pouvoir recevoir le focus.
    if (cases.size && !cases.has(choisi)) [...cases.values()][indexGauche()].tabIndex = 0;
  };

  const construire = (ancre) => {
    cases.clear();
    const lignes = [];
    for (let ecart = -PORTEE; ecart <= PORTEE; ecart += 1) {
      const jour = ajouterJours(ancre, ecart);
      const ligne = document.createElement("li");
      const bouton = creerCase(jour, false);
      cases.set(jour, bouton);
      ligne.append(bouton);
      lignes.push(ligne);
    }
    hote.replaceChildren(...lignes);
  };

  const pas = () => hote.children[1].offsetLeft - hote.children[0].offsetLeft;
  const indexGauche = () => {
    const taille = hote.children.length > 1 ? pas() : 0;
    return taille ? Math.min(cases.size - 1, Math.round(hote.scrollLeft / taille)) : PORTEE;
  };

  const placer = (gauche, doux) => {
    const anime = doux && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    hote.scrollTo({ left: gauche, behavior: anime ? "smooth" : "instant" });
  };

  const centrer = (jour, doux) => {
    if (!hote.clientWidth) return;
    const visibles = Math.round(hote.clientWidth / pas());
    placer(cases.get(jour).parentElement.offsetLeft - Math.floor((visibles - 1) / 2) * pas(), doux);
  };

  const estVisible = (jour) => {
    const bouton = cases.get(jour);
    if (!bouton || !hote.clientWidth) return false;
    const cadre = hote.getBoundingClientRect();
    const boite = bouton.getBoundingClientRect();
    return boite.left >= cadre.left - 2 && boite.right <= cadre.right + 2;
  };

  /** Prolonge le ruban quand un bord approche ; les cases visibles ne bougent pas. */
  const prolonger = () => {
    const index = indexGauche();
    if (index >= MARGE && index < cases.size - MARGE - 14) return;
    const jours = [...cases.keys()];
    const repere = jours[index];
    const decalage = hote.scrollLeft - cases.get(repere).parentElement.offsetLeft;
    const actif = hote.contains(document.activeElement) ? document.activeElement.dataset.jour : null;
    construire(repere);
    actualiser();
    placer(cases.get(repere).parentElement.offsetLeft + decalage, false);
    if (actif && cases.has(actif)) cases.get(actif).focus({ preventScroll: true });
  };

  const attendreRepos = () => {
    window.clearTimeout(minuteur);
    minuteur = window.setTimeout(() => {
      if (doigtPose || !hote.clientWidth) return;
      prolonger();
      auRepos();
    }, REPOS);
  };

  hote.addEventListener("scroll", attendreRepos, { passive: true });
  hote.addEventListener("touchstart", () => { doigtPose = true; }, { passive: true });
  ["touchend", "touchcancel"].forEach((nom) => {
    hote.addEventListener(nom, () => { doigtPose = false; attendreRepos(); }, { passive: true });
  });

  hote.addEventListener("keydown", (evenement) => {
    const sens = { ArrowLeft: -1, ArrowRight: 1 }[evenement.key];
    const { jour } = evenement.target.dataset;
    if (!sens || !jour) return;
    const voisin = cases.get(ajouterJours(jour, sens));
    if (!voisin) return;
    evenement.preventDefault();
    evenement.target.tabIndex = -1;
    voisin.tabIndex = 0;
    voisin.focus();
  });

  // Première ouverture, rotation, fenêtre redimensionnée : le jour choisi revient au milieu.
  new ResizeObserver(() => {
    if (hote.clientWidth === largeur) return;
    largeur = hote.clientWidth;
    if (!largeur || !cases.size) return;
    if (!cases.has(choisi)) {
      construire(choisi);
      actualiser();
    }
    centrer(choisi, false);
    auRepos();
  }).observe(hote);

  return {
    estVisible,
    /** Redessine l'état des cases, sans toucher au défilement. */
    actualiser(jour) {
      choisi = jour;
      if (!cases.size) construire(jour);
      actualiser();
    },
    /** Amène un jour à l'écran s'il n'y est pas ; `centre` le ramène toujours au milieu. */
    montrer(jour, { centre = false } = {}) {
      if (!cases.has(jour)) {
        construire(jour);
        actualiser();
        centrer(jour, false);
      } else if (centre || !estVisible(jour)) {
        centrer(jour, true);
      }
    }
  };
}

/* ------------------------------------------------------------------ calendrier */

const TYPES_RACCOURCI = { prise: "Prise", fin: "Fin", debut: "Début" };

function creerBouton(classe, contenu, attributs = {}) {
  const bouton = document.createElement("button");
  bouton.type = "button";
  bouton.className = classe;
  if (typeof contenu === "string") bouton.textContent = contenu;
  else bouton.append(...contenu);
  for (const [nom, valeur] of Object.entries(attributs)) bouton.setAttribute(nom, valeur);
  return bouton;
}

function creerIcone(nom, taille) {
  const icone = document.createElement("icone-tabler");
  icone.setAttribute("nom", nom);
  icone.setAttribute("taille", taille);
  return icone;
}

/**
 * Calendrier posé sous la barre : un mois, ou les douze mois d'une année pour
 * aller loin, et des raccourcis vers les dates des traitements.
 *
 * @param {object} options
 * @param {HTMLElement} options.hote panneau à remplir
 * @param {HTMLElement} options.declencheur bouton qui l'ouvre
 * @param {(jour: string) => {total: number, faites: number, connu: boolean}} options.decrire
 * @param {() => string} options.jourChoisi
 * @param {() => {type: string, jour: string, noms: string[]}[]} options.raccourcis
 */
export function creerCalendrier({ hote, declencheur, decrire, jourChoisi, raccourcis }) {
  let annee = 0;
  let mois = 0;
  let parAnnee = false;

  const precedent = creerBouton("bouton bouton--discret calendrier__fleche", [creerIcone("fleche-gauche", "18")]);
  const suivant = creerBouton("bouton bouton--discret calendrier__fleche", [creerIcone("fleche-droite", "18")]);
  const texteNiveau = document.createElement("span");
  const niveau = creerBouton("bouton bouton--discret", [texteNiveau, creerIcone("chevron", "14")]);
  const tete = document.createElement("div");
  tete.className = "calendrier__tete";
  tete.append(precedent, niveau, suivant);
  const corps = document.createElement("div");
  corps.className = "calendrier__corps";
  const pied = document.createElement("div");
  pied.className = "calendrier__raccourcis";
  hote.append(tete, corps, pied);

  const allerAuMois = (jour) => {
    const date = depuisISO(jour);
    annee = date.getFullYear();
    mois = date.getMonth();
  };

  const rendreMois = () => {
    const noms = document.createElement("div");
    noms.className = "calendrier__semaine";
    noms.setAttribute("aria-hidden", "true");
    noms.append(...JOURS_SEMAINE.map((nom) => {
      const element = document.createElement("span");
      element.textContent = nom;
      return element;
    }));
    const grille = document.createElement("div");
    grille.className = "calendrier__jours";
    const contexte = { choisi: jourChoisi(), aujourdHui: aujourdHuiISO(), decrire };
    const jours = joursDuMois(annee, mois);
    const boutons = jours.map((jour) => {
      const bouton = creerCase(jour, true);
      actualiserCase(bouton, contexte);
      bouton.classList.toggle("case-jour--hors", depuisISO(jour).getMonth() !== mois);
      return bouton;
    });
    if (!jours.includes(contexte.choisi)) boutons.find((bouton) => bouton.dataset.jour.endsWith("-01")).tabIndex = 0;
    grille.append(...boutons);
    corps.replaceChildren(noms, grille);
  };

  const rendreAnnee = () => {
    const grille = document.createElement("div");
    grille.className = "calendrier__mois";
    grille.append(...Array.from({ length: 12 }, (_, index) =>
      creerBouton("bouton bouton--discret", nomMois(annee, index), { "data-mois": index, "aria-pressed": index === mois })));
    corps.replaceChildren(grille);
  };

  const rendre = () => {
    texteNiveau.textContent = parAnnee ? String(annee) : nomMois(annee, mois, { month: "long", year: "numeric" });
    niveau.setAttribute("aria-label", parAnnee ? `${annee}, revenir au mois` : `${texteNiveau.textContent}, choisir un autre mois`);
    precedent.setAttribute("aria-label", parAnnee ? "Année précédente" : "Mois précédent");
    suivant.setAttribute("aria-label", parAnnee ? "Année suivante" : "Mois suivant");
    if (parAnnee) rendreAnnee();
    else rendreMois();
  };

  const rendreRaccourcis = () => {
    const dates = raccourcis();
    pied.hidden = !dates.length;
    pied.replaceChildren(...dates.map(({ type, jour, noms }) => {
      const nom = document.createElement("span");
      nom.className = "calendrier__raccourci-nom";
      nom.textContent = noms.join(", ");
      const date = document.createElement("span");
      date.className = "calendrier__raccourci-date";
      date.textContent = `${TYPES_RACCOURCI[type]} · ${libelleDate(jour)}`;
      return creerBouton("bouton bouton--discret calendrier__raccourci", [nom, date], { "data-action": "jour-choisir", "data-jour": jour });
    }));
  };

  const focaliserJour = (jour) => {
    const bouton = corps.querySelector(jour ? `[data-jour="${jour}"]` : ".case-jour[tabindex='0']");
    if (bouton) bouton.focus({ preventScroll: true });
  };

  const decaler = (sens) => {
    if (parAnnee) annee += sens;
    else {
      const date = new Date(annee, mois + sens, 1, 12);
      annee = date.getFullYear();
      mois = date.getMonth();
    }
    rendre();
  };

  const fermer = ({ rendreFocus = false } = {}) => {
    if (hote.hidden) return;
    hote.hidden = true;
    declencheur.setAttribute("aria-expanded", "false");
    if (rendreFocus) declencheur.focus({ preventScroll: true });
  };

  const ouvrir = () => {
    parAnnee = false;
    allerAuMois(jourChoisi());
    rendre();
    rendreRaccourcis();
    hote.hidden = false;
    declencheur.setAttribute("aria-expanded", "true");
    focaliserJour();
  };

  precedent.addEventListener("click", () => decaler(-1));
  suivant.addEventListener("click", () => decaler(1));
  niveau.addEventListener("click", () => {
    parAnnee = !parAnnee;
    rendre();
  });
  corps.addEventListener("click", (evenement) => {
    const bouton = evenement.target.closest("[data-mois]");
    if (!bouton) return;
    mois = Number(bouton.dataset.mois);
    parAnnee = false;
    rendre();
    focaliserJour();
  });

  hote.addEventListener("keydown", (evenement) => {
    if (evenement.key === "Escape") {
      evenement.stopPropagation();
      fermer({ rendreFocus: true });
      return;
    }
    const jour = corps.contains(evenement.target) ? evenement.target.dataset.jour : null;
    if (!jour) return;
    const ecart = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[evenement.key];
    let cible = ecart ? ajouterJours(jour, ecart) : null;
    if (evenement.key === "PageUp" || evenement.key === "PageDown") {
      const date = depuisISO(jour);
      const autre = date.getMonth() + (evenement.key === "PageUp" ? -1 : 1);
      const dernier = new Date(date.getFullYear(), autre + 1, 0).getDate();
      cible = versISO(new Date(date.getFullYear(), autre, Math.min(date.getDate(), dernier), 12));
    }
    if (!cible) return;
    evenement.preventDefault();
    if (depuisISO(cible).getMonth() !== mois || depuisISO(cible).getFullYear() !== annee) {
      allerAuMois(cible);
      rendre();
    }
    focaliserJour(cible);
  });

  const dehors = (element) => !hote.contains(element) && !declencheur.contains(element);
  document.addEventListener("pointerdown", (evenement) => {
    if (!hote.hidden && dehors(evenement.target)) fermer();
  });
  hote.addEventListener("focusout", (evenement) => {
    if (evenement.relatedTarget && dehors(evenement.relatedTarget)) fermer();
  });

  return {
    fermer,
    contient: (element) => hote.contains(element),
    basculer: () => (hote.hidden ? ouvrir() : fermer({ rendreFocus: true }))
  };
}
