/**
 * vue-rendez-vous.js — onglet Rendez-vous : liste classée par action, fiche d'un
 * suivi, parcours de prise de rendez-vous et fréquences par spécialité.
 */
import { aujourdHuiISO, depuisISO, formaterDate } from "./logique.js";
import {
  MOIS_MAXIMUM, estDoctolib, extraireProfil, formaterMois, frequenceDeSpecialite, listerSpecialites,
  nommerSpecialite, nommerSuivi, normaliserRegistre, reglerSpecialite, situerSuivi, terminerRendezVous
} from "./rendez-vous.js";

const CLE_SUIVIS = "monsuiviordo.rendez-vous.v1";
const GROUPES = { chercher: "À prendre maintenant", pris: "Rendez-vous pris", "plus-tard": "Plus tard" };
const JOUR = 86400000;

function element(balise, { classe, donnees, ...proprietes } = {}, ...enfants) {
  const noeud = Object.assign(document.createElement(balise), proprietes);
  if (classe) noeud.className = classe;
  Object.assign(noeud.dataset, donnees);
  noeud.append(...enfants.filter((enfant) => enfant !== null && enfant !== ""));
  return noeud;
}

function icone(nom, taille = 16) {
  const dessin = document.createElement("icone-tabler");
  dessin.setAttribute("nom", nom);
  dessin.setAttribute("taille", String(taille));
  return dessin;
}

function bouton(texte, action, variante = "", nomIcone = "") {
  const libelle = element("span", { classe: "bouton__libelle", textContent: texte });
  return element("button", { type: "button", classe: `bouton ${variante}`.trim(), donnees: { actionSuivi: action } }, nomIcone ? icone(nomIcone) : null, libelle);
}

const ecartJours = (debut, fin) => Math.round((depuisISO(fin) - depuisISO(debut)) / JOUR);

/** 58 → « 58 jours » ; au-delà de deux mois, en mois. */
function compter(jours) {
  const nombre = Math.abs(jours);
  return nombre < 60 ? [nombre, nombre > 1 ? "jours" : "jour"] : [Math.round(nombre / 30.44), "mois"];
}

function ecrireJour(iso, aujourdHui) {
  const annee = iso.slice(0, 4) === aujourdHui.slice(0, 4) ? undefined : "numeric";
  return depuisISO(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: annee });
}

/* ------------------------------------------------------------------ cartes */

/** Rond : dernière visite. Barre : attente. Zone claire : moment de chercher. Trait : aujourd'hui. */
function construireRail({ dernier, chercher, prochain, retard }, aujourdHui) {
  const total = Math.max(1, ecartJours(dernier, prochain > aujourdHui ? prochain : aujourdHui));
  const position = (date) => Math.max(0, Math.min(100, (ecartJours(dernier, date) / total) * 100));
  const rail = element("div", { classe: "rail" });
  rail.setAttribute("aria-hidden", "true");
  const tracer = (genre, debut, fin) => {
    const trait = element("span", { classe: `rail__${genre}` });
    trait.style.left = `${position(debut)}%`;
    if (fin) trait.style.width = `${position(fin) - position(debut)}%`;
    if (!fin || position(fin) > position(debut)) rail.append(trait);
  };
  tracer("attente", dernier, chercher);
  tracer("chercher", chercher, prochain);
  if (retard) tracer("retard", prochain, aujourdHui);
  tracer("aujourdhui", aujourdHui);
  tracer("visite", dernier);
  return rail;
}

function construireEcheance(situation, aujourdHui) {
  const dater = (libelle, date, classe = "") => element("span", { classe }, `${libelle} : `, element("b", { textContent: formaterMois(date) }));
  return [
    construireRail(situation, aujourdHui),
    element("p", { classe: "suivi__dates" },
      dater("Dernier", situation.dernier),
      situation.avance ? dater("Chercher dès", situation.chercher, "suivi__chercher") : null,
      dater("À prévoir", situation.prochain))
  ];
}

const guiderListeAttente = (suivi) => !suivi.lien || estDoctolib(suivi.lien);

function construirePris(suivi, aujourdHui) {
  const { date, heure, listeAttente } = suivi.rendezVous;
  const bloc = element("div", { classe: "suivi__pris" }, element("strong", { textContent: `${ecrireJour(date, aujourdHui)}${heure ? ` à ${heure}` : ""}` }));
  if (date < aujourdHui) bloc.append(element("span", {}, icone("attente", 15), "Date passée : la visite a-t-elle eu lieu ?"));
  else if (date > aujourdHui && guiderListeAttente(suivi)) {
    bloc.append(element("span", {}, icone(listeAttente ? "succes" : "attente", 15),
      listeAttente ? "Liste d'attente Doctolib activée" : "Liste d'attente Doctolib pas encore activée"));
  }
  return bloc;
}

function construireHistorique(historique) {
  if (!historique.length) return null;
  return element("details", { classe: "suivi__historique" },
    element("summary", { textContent: historique.length > 1 ? `${historique.length} visites` : "1 visite" }),
    element("ul", {}, ...historique.map(({ date, note }) => element("li", {}, element("span", { textContent: formaterDate(date) }), element("span", { textContent: note || "Sans note" })))));
}

function construireCompte(suivi, situation, aujourdHui) {
  const cible = suivi.rendezVous?.date ?? situation.prochain;
  if (!cible || (suivi.rendezVous && cible < aujourdHui)) return null;
  const [nombre, unite] = compter(ecartJours(aujourdHui, cible));
  const suffixe = suivi.rendezVous ? "" : situation.retard ? " de retard" : nombre > 1 ? " restants" : " restant";
  return element("p", { classe: "suivi__compte" }, element("span", { classe: "suivi__nombre", textContent: String(nombre) }), element("span", { classe: "suivi__unite", textContent: unite + suffixe }));
}

function construireCarte({ suivi, situation }, aujourdHui) {
  const titre = nommerSuivi(suivi);
  const details = [suivi.specialite ? suivi.nom : "", suivi.ville].filter(Boolean).join(" · ");
  const carte = element("article", { classe: `suivi${situation.retard ? " suivi--retard" : ""}`, donnees: { suivi: suivi.id } },
    element("div", { classe: "suivi__tete" },
      element("div", {}, element("h3", { textContent: titre }), details ? element("p", { classe: "suivi__details", textContent: details }) : null),
      construireCompte(suivi, situation, aujourdHui)));
  if (suivi.rendezVous) carte.append(construirePris(suivi, aujourdHui));
  else if (situation.dernier) carte.append(...construireEcheance(situation, aujourdHui));
  else carte.append(element("p", { classe: "suivi__details", textContent: "Aucune visite enregistrée." }));

  const actions = element("div", { classe: "suivi__actions" });
  if (!suivi.rendezVous) actions.append(bouton("Prendre rendez-vous", "prendre", situation.groupe === "chercher" ? "bouton--actif" : "bouton--texte", "calendrier"));
  else {
    if (suivi.rendezVous.date <= aujourdHui) actions.append(bouton("Visite faite", "faite", "bouton--actif", "succes"));
    actions.append(bouton("Changer la date", "prendre", "bouton--texte"));
  }
  actions.append(bouton("Modifier", "modifier", "bouton--texte"));
  for (const action of actions.children) action.setAttribute("aria-label", `${action.textContent} : ${titre}`);
  carte.append(actions);
  const historique = construireHistorique(suivi.historique);
  if (historique) carte.append(historique);
  return carte;
}

/* -------------------------------------------------------------- fréquences */

/** Deux compteurs liés : l'avance ne dépasse jamais l'intervalle. */
function construireReglage({ mois, avance }, nom, surChangement = () => {}) {
  const valeurs = { mois, avance };
  const champs = {};
  const fixer = (cle, brut) => {
    const nombre = Math.round(Number(brut));
    if (cle === "mois") valeurs.mois = Math.min(MOIS_MAXIMUM, Math.max(1, nombre || 1));
    else valeurs.avance = Math.max(0, nombre || 0);
    valeurs.avance = Math.min(valeurs.avance, valeurs.mois);
    champs.mois.value = valeurs.mois;
    champs.avance.value = valeurs.avance;
    surChangement({ ...valeurs });
  };
  const compteur = (cle, libelle) => {
    const champ = element("input", { type: "number", min: cle === "mois" ? 1 : 0, max: MOIS_MAXIMUM, step: 1, inputMode: "numeric", value: valeurs[cle] });
    champ.setAttribute("aria-label", nom ? `${nom}, ${libelle.toLowerCase()}` : libelle);
    champ.addEventListener("change", () => fixer(cle, champ.value));
    champs[cle] = champ;
    const pas = (sens, signe, mot) => {
      const touche = element("button", { type: "button", textContent: signe });
      touche.setAttribute("aria-label", `${libelle} : un mois de ${mot}`);
      touche.addEventListener("click", () => fixer(cle, valeurs[cle] + sens));
      return touche;
    };
    return element("div", { classe: "compteur" }, element("span", { classe: "champ__libelle", textContent: libelle }),
      element("div", { classe: "compteur__pas" }, pas(-1, "−", "moins"), champ, pas(1, "+", "plus")));
  };
  const bloc = element("div", { classe: "reglage" }, compteur("mois", "Tous les (mois)"), compteur("avance", "Chercher avant (mois)"));
  return { bloc, lire: () => ({ ...valeurs }) };
}

const resumerFrequence = ({ mois, avance }) => `tous les ${mois} mois, ${avance ? `chercher ${avance} mois avant` : "sans avance"}`;

/* ------------------------------------------------------------------- onglet */

function lireRegistre() {
  try {
    return normaliserRegistre(JSON.parse(localStorage.getItem(CLE_SUIVIS)));
  } catch {
    return normaliserRegistre(null);
  }
}

export function initialiserRendezVous({ vue, onglet, notifier, confirmer, surChangement }) {
  const trouver = (id) => document.getElementById(id);
  const liste = trouver("rdv-liste");
  const vide = trouver("rdv-vide");
  const outils = trouver("rdv-outils");
  const fiche = { dialogue: trouver("dialogue-suivi"), formulaire: trouver("formulaire-suivi") };
  const prise = { dialogue: trouver("dialogue-prise-rdv"), formulaire: trouver("formulaire-prise-rdv") };
  const frequences = { dialogue: trouver("dialogue-frequences"), liste: trouver("frequences-liste") };
  let registre = lireRegistre();
  let idOuvert = null;
  let reglage = null;
  let visites = [];
  let jourAffiche = "";

  const trouverSuivi = (id) => registre.suivis.find((suivi) => suivi.id === id);

  function afficher() {
    const aujourdHui = aujourdHuiISO();
    const situations = registre.suivis.map((suivi) => ({ suivi, situation: situerSuivi(suivi, registre.frequences, aujourdHui) }));
    const aChercher = situations.filter(({ situation }) => situation.groupe === "chercher").length;
    trouver("rdv-compteur").textContent = aChercher ? String(aChercher) : "";
    onglet.setAttribute("aria-label", aChercher ? `Rendez-vous, ${aChercher} à prendre` : "Rendez-vous");
    jourAffiche = aujourdHui;
    vide.hidden = Boolean(situations.length);
    outils.hidden = !situations.length;
    const cible = ({ suivi, situation }) => suivi.rendezVous?.date ?? situation.prochain;
    liste.replaceChildren(...Object.entries(GROUPES).flatMap(([groupe, libelle]) => {
      const membres = situations.filter(({ situation }) => situation.groupe === groupe)
        .sort((a, b) => cible(a).localeCompare(cible(b)) || nommerSuivi(a.suivi).localeCompare(nommerSuivi(b.suivi), "fr"));
      if (!membres.length) return [];
      return element("section", { classe: "rendez-vous__groupe" },
        element("h2", {}, libelle, element("span", { textContent: String(membres.length) })),
        ...membres.map((membre) => construireCarte(membre, aujourdHui)));
    }));
  }

  function enregistrer(nouveau) {
    const valide = normaliserRegistre(nouveau);
    try {
      localStorage.setItem(CLE_SUIVIS, JSON.stringify(valide));
    } catch {
      notifier("Impossible d'enregistrer les rendez-vous sur cet appareil.", "alerte");
      return false;
    }
    registre = valide;
    afficher();
    surChangement();
    return true;
  }

  const remplacer = (suivi) => enregistrer({ ...registre, suivis: registre.suivis.map((courant) => (courant.id === suivi.id ? suivi : courant)) });

  /** La carte a été redessinée sous le dialogue : le focus y revient s'il s'est perdu. */
  function rendreFocus() {
    const actif = document.activeElement;
    if (actif !== document.body && !actif.closest("dialog:not([open])")) return;
    const carte = idOuvert && liste.querySelector(`[data-suivi="${idOuvert}"]`);
    (carte?.querySelector("button") ?? (outils.hidden ? vide : outils).querySelector("button"))?.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------ fiche */

  const champs = fiche.formulaire.elements;

  function peindreFrequence() {
    const specialite = nommerSpecialite(champs.specialite.value, listerSpecialites(registre));
    trouver("suivi-frequence-aide").textContent = `${specialite || "Par défaut"} : ${resumerFrequence(frequenceDeSpecialite(registre.frequences, specialite))}.`;
    trouver("suivi-reglage").hidden = champs.commune.checked;
  }

  function peindreVisites() {
    trouver("suivi-visites").replaceChildren(...visites.map((visite, rang) => {
      const jour = formaterDate(visite.date);
      const note = element("input", { type: "text", classe: "champ__saisie", maxLength: 200, value: visite.note, placeholder: "Note" });
      note.setAttribute("aria-label", `Note de la visite du ${jour}`);
      note.addEventListener("input", () => { visite.note = note.value; });
      const retirer = element("button", { type: "button", classe: "bouton bouton--icone" }, icone("corbeille"));
      retirer.setAttribute("aria-label", `Retirer la visite du ${jour}`);
      retirer.addEventListener("click", () => {
        visites.splice(rang, 1);
        peindreVisites();
        trouver("titre-dialogue-suivi").focus();
      });
      return element("li", {}, element("span", { textContent: jour }), note, retirer);
    }));
    trouver("suivi-visites-titre").hidden = !visites.length;
  }

  function ouvrirFiche(suivi) {
    idOuvert = suivi?.id ?? null;
    fiche.formulaire.reset();
    trouver("suivi-message").textContent = "";
    trouver("titre-dialogue-suivi").textContent = suivi ? "Modifier le suivi" : "Ajouter un suivi";
    trouver("suivi-visite-libelle").textContent = suivi ? "Ajouter une visite passée" : "Dernière visite (facultatif)";
    trouver("suivi-supprimer").hidden = !suivi;
    trouver("suivi-specialites").replaceChildren(...listerSpecialites(registre).map((nom) => element("option", { value: nom })));
    champs.visite.max = aujourdHuiISO();
    for (const nom of ["specialite", "nom", "ville", "lien"]) champs[nom].value = suivi?.[nom] ?? "";
    champs.commune.checked = !suivi?.frequence;
    reglage = construireReglage(suivi?.frequence ?? frequenceDeSpecialite(registre.frequences, suivi?.specialite ?? ""), "");
    trouver("suivi-reglage").replaceChildren(reglage.bloc);
    visites = (suivi?.historique ?? []).map((visite) => ({ ...visite }));
    peindreVisites();
    peindreFrequence();
    fiche.dialogue.showModal();
    fiche.dialogue.scrollTop = 0;
  }

  /** Lien ou texte partagé par Doctolib : complète les champs restés vides. */
  function lireSaisieLien() {
    const saisie = champs.lien.value.trim();
    if (!saisie) return true;
    const profil = extraireProfil(saisie);
    if (!profil) return false;
    champs.lien.value = profil.lien;
    const remplis = ["specialite", "nom", "ville"].filter((nom) => profil[nom] && !champs[nom].value.trim());
    for (const nom of remplis) champs[nom].value = profil[nom].slice(0, champs[nom].maxLength);
    if (remplis.length) trouver("suivi-message").textContent = "Champs complétés d'après le lien : vérifiez-les.";
    peindreFrequence();
    return true;
  }

  champs.lien.addEventListener("change", () => {
    trouver("suivi-message").textContent = "";
    if (!lireSaisieLien()) trouver("suivi-message").textContent = "Lien non reconnu : il doit commencer par https://.";
  });
  champs.lien.addEventListener("paste", () => setTimeout(lireSaisieLien));
  champs.specialite.addEventListener("input", peindreFrequence);
  champs.commune.addEventListener("change", () => {
    if (!champs.commune.checked) {
      reglage = construireReglage(frequenceDeSpecialite(registre.frequences, champs.specialite.value), "");
      trouver("suivi-reglage").replaceChildren(reglage.bloc);
    }
    peindreFrequence();
  });

  fiche.formulaire.addEventListener("submit", (evenement) => {
    evenement.preventDefault();
    if (!lireSaisieLien()) {
      trouver("suivi-message").textContent = "Lien non reconnu : il doit commencer par https://.";
      champs.lien.focus();
      return;
    }
    const ancien = trouverSuivi(idOuvert);
    const nouveau = {
      id: ancien?.id,
      specialite: nommerSpecialite(champs.specialite.value, listerSpecialites(registre)),
      nom: champs.nom.value, ville: champs.ville.value, lien: champs.lien.value,
      frequence: champs.commune.checked ? null : reglage.lire(),
      rendezVous: ancien?.rendezVous ?? null,
      historique: [...visites, { date: champs.visite.value, note: champs.note.value }]
    };
    if (!nouveau.specialite) return;
    const suivis = ancien ? registre.suivis.map((courant) => (courant === ancien ? nouveau : courant)) : [...registre.suivis, nouveau];
    if (!enregistrer({ ...registre, suivis })) return;
    if (!ancien) idOuvert = registre.suivis.at(-1).id;
    fiche.dialogue.close();
    if (!ancien) {
      const carte = liste.querySelector(`[data-suivi="${idOuvert}"]`);
      carte.classList.add("est-nouveau");
      carte.scrollIntoView({ block: "center" });
    }
    notifier(ancien ? "Suivi modifié." : "Suivi ajouté.");
  });

  trouver("suivi-supprimer").addEventListener("click", async () => {
    const suivi = trouverSuivi(idOuvert);
    if (!suivi || !(await confirmer(`Supprimer le suivi « ${nommerSuivi(suivi)} » et son historique ?`, "Supprimer"))) return;
    if (enregistrer({ ...registre, suivis: registre.suivis.filter((courant) => courant !== suivi) })) {
      fiche.dialogue.close();
      notifier("Suivi supprimé.");
    }
  });

  /* --------------------------------------------- prise de rendez-vous */

  function ouvrirPrise(suivi) {
    idOuvert = suivi.id;
    const { elements } = prise.formulaire;
    prise.formulaire.reset();
    trouver("prise-rdv-suivi").textContent = [nommerSuivi(suivi), suivi.specialite ? suivi.nom : ""].filter(Boolean).join(" · ");
    const lien = trouver("prise-rdv-lien");
    lien.href = suivi.lien || "https://www.doctolib.fr/";
    lien.querySelector(".bouton__libelle").textContent = !suivi.lien ? "Ouvrir Doctolib" : estDoctolib(suivi.lien) ? "Ouvrir la fiche Doctolib" : "Ouvrir la page de réservation";
    trouver("prise-rdv-aide").hidden = Boolean(suivi.lien);
    trouver("prise-rdv-attente").hidden = !guiderListeAttente(suivi);
    elements.date.value = suivi.rendezVous?.date ?? "";
    elements.heure.value = suivi.rendezVous?.heure ?? "";
    elements.listeAttente.checked = suivi.rendezVous?.listeAttente ?? false;
    trouver("prise-rdv-annuler").hidden = !suivi.rendezVous;
    prise.dialogue.showModal();
    prise.dialogue.scrollTop = 0;
  }

  prise.formulaire.addEventListener("submit", (evenement) => {
    evenement.preventDefault();
    const { date, heure, listeAttente } = prise.formulaire.elements;
    const suivi = trouverSuivi(idOuvert);
    if (!suivi || !date.value) return;
    if (!remplacer({ ...suivi, rendezVous: { date: date.value, heure: heure.value, listeAttente: listeAttente.checked } })) return;
    prise.dialogue.close();
    notifier("Rendez-vous enregistré.");
  });

  trouver("prise-rdv-annuler").addEventListener("click", () => {
    const suivi = trouverSuivi(idOuvert);
    if (!suivi || !remplacer({ ...suivi, rendezVous: null })) return;
    prise.dialogue.close();
    notifier("Rendez-vous retiré du suivi. Pensez à l'annuler aussi auprès du cabinet.", "info");
  });

  function marquerFaite(suivi) {
    const termine = terminerRendezVous(suivi);
    if (termine === suivi || !remplacer(termine)) return;
    idOuvert = suivi.id;
    rendreFocus();
    notifier(`Visite ajoutée. Prochaine à prévoir en ${formaterMois(situerSuivi(termine, registre.frequences).prochain)}.`);
  }

  /* ------------------------------------------------------- fréquences */

  function ouvrirFrequences() {
    idOuvert = null;
    frequences.liste.replaceChildren(...listerSpecialites(registre).map((specialite) => {
      const { bloc } = construireReglage(frequenceDeSpecialite(registre.frequences, specialite), specialite, (valeur) => {
        enregistrer({ ...registre, frequences: reglerSpecialite(registre.frequences, specialite, valeur) });
      });
      return element("li", {}, element("strong", { textContent: specialite }), bloc);
    }));
    frequences.dialogue.showModal();
    frequences.dialogue.scrollTop = 0;
  }

  /* ------------------------------------------------------------ gestes */

  const ACTIONS = { nouveau: () => ouvrirFiche(), frequences: ouvrirFrequences, modifier: ouvrirFiche, prendre: ouvrirPrise, faite: marquerFaite };

  vue.addEventListener("click", (evenement) => {
    const touche = evenement.target.closest("[data-action-suivi]");
    if (!touche) return;
    ACTIONS[touche.dataset.actionSuivi]?.(trouverSuivi(touche.closest("[data-suivi]")?.dataset.suivi));
  });
  for (const { dialogue } of [fiche, prise, frequences]) dialogue.addEventListener("close", rendreFocus);

  // Application laissée ouverte : les échéances changent avec le jour.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && jourAffiche !== aujourdHuiISO()) afficher();
  });
  afficher();

  return { afficher, lire: () => registre, restaurer: enregistrer };
}
