import { aujourdHuiISO, formaterDate } from "./logique.js";
import { creerRappelAgenda, extraireProfil, normaliserSuivis, situerSuivi, terminerRendezVous } from "./rendez-vous.js";

const CLE_SUIVIS = "monsuiviordo.rendez-vous.v1";
const GROUPES = { chercher: "À chercher maintenant", pris: "Déjà pris", anticiper: "À anticiper" };
const CHAMPS = ["nom", "ville", "specialite", "lien", "intervalleMois", "delaiJours", "datePrevue"];

function element(balise, texte, classe) {
  const noeud = document.createElement(balise);
  if (texte) noeud.textContent = texte;
  if (classe) noeud.className = classe;
  return noeud;
}

function construireBouton(texte, action) {
  const bouton = element("button", texte, "bouton bouton--discret");
  bouton.type = "button";
  bouton.dataset.actionSuivi = action;
  return bouton;
}

function construireLien(lien) {
  const ancre = element("a", "Prendre rendez-vous", "bouton bouton--discret");
  ancre.href = lien;
  ancre.target = "_blank";
  ancre.rel = "noopener noreferrer";
  return ancre;
}

function construireCarte(suivi, situation, aujourdHui) {
  const carte = element("article", "", "groupe rendez-vous__carte");
  const meta = [suivi.specialite, suivi.ville].filter(Boolean).join(" · ");
  const ligne = suivi.datePrevue
    ? `${suivi.datePrevue < aujourdHui ? "Date passée à confirmer" : "Rendez-vous"} : ${formaterDate(suivi.datePrevue)}`
    : situation.visite
      ? `Visite souhaitée le ${formaterDate(situation.visite)} · Chercher dès le ${formaterDate(situation.recherche)}`
      : "Aucune visite enregistrée.";
  const actions = element("div", "", "rendez-vous__actions");
  carte.dataset.suivi = suivi.id;
  carte.append(element("h3", suivi.nom));
  if (meta) carte.append(element("p", meta, "champ__aide"));
  carte.append(element("p", ligne));
  if (suivi.historique.length) {
    const historique = element("details");
    const dates = element("ul");
    historique.append(element("summary", `Historique (${suivi.historique.length})`), dates);
    for (const date of suivi.historique) dates.append(element("li", formaterDate(date)));
    carte.append(historique);
  }
  if (suivi.lien) actions.append(construireLien(suivi.lien));
  if (!suivi.datePrevue) actions.append(construireBouton("Rappel agenda", "agenda"));
  if (suivi.datePrevue && suivi.datePrevue <= aujourdHui) actions.append(construireBouton("Marquer effectué", "effectue"));
  actions.append(construireBouton("Modifier", "modifier"));
  carte.append(actions);
  return carte;
}

function telechargerRappel(suivi) {
  const aujourdHui = aujourdHuiISO();
  const { recherche } = situerSuivi(suivi, aujourdHui);
  const date = recherche > aujourdHui ? recherche : aujourdHui;
  const contenu = creerRappelAgenda(suivi, date);
  const url = URL.createObjectURL(new Blob([contenu], { type: "text/calendar;charset=utf-8" }));
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = "rappel-rendez-vous.ics";
  lien.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function lireSuivis() {
  try {
    return normaliserSuivis(JSON.parse(localStorage.getItem(CLE_SUIVIS)));
  } catch {
    return [];
  }
}

export function initialiserRendezVous({ vue, dialogue, formulaire, notifier, confirmer }) {
  const liste = vue.querySelector("#liste-situations-rdv");
  const vide = vue.querySelector("#rdv-vide");
  const message = formulaire.querySelector("#rdv-message");
  const titre = formulaire.querySelector("#titre-dialogue-rdv");
  const boutonSupprimer = formulaire.querySelector("#rdv-supprimer");
  const champs = formulaire.elements;
  let suivis = lireSuivis(), idEdite = null;

  function afficher() {
    const aujourdHui = aujourdHuiISO();
    const situations = suivis.map((suivi) => ({ suivi, situation: situerSuivi(suivi, aujourdHui) }));
    vide.hidden = Boolean(suivis.length);
    liste.replaceChildren();
    for (const [groupe, libelle] of Object.entries(GROUPES)) {
      const cartes = situations.filter(({ situation }) => situation.groupe === groupe).sort((premier, second) => {
        const datePremier = groupe === "pris" ? premier.suivi.datePrevue : premier.situation.recherche;
        const dateSecond = groupe === "pris" ? second.suivi.datePrevue : second.situation.recherche;
        return datePremier.localeCompare(dateSecond) || premier.suivi.nom.localeCompare(second.suivi.nom, "fr");
      });
      if (!cartes.length) continue;
      const section = element("section", "", "rendez-vous__groupe");
      const compteur = element("span", String(cartes.length), "groupe__compte");
      const titreGroupe = element("h2", libelle, "groupe__titre");
      titreGroupe.append(compteur);
      section.append(titreGroupe, ...cartes.map(({ suivi, situation }) => construireCarte(suivi, situation, aujourdHui)));
      liste.append(section);
    }
  }

  function enregistrer(nouveaux) {
    const valides = normaliserSuivis(nouveaux);
    try {
      localStorage.setItem(CLE_SUIVIS, JSON.stringify(valides));
    } catch {
      notifier("Impossible d’enregistrer les rendez-vous sur cet appareil.");
      return false;
    }
    suivis = valides;
    afficher();
    return true;
  }

  function ouvrir(suivi) {
    idEdite = suivi?.id ?? null;
    formulaire.reset();
    champs.visitePassee.max = aujourdHuiISO();
    message.textContent = "";
    titre.textContent = suivi ? "Modifier le suivi" : "Ajouter un suivi";
    boutonSupprimer.hidden = !suivi;
    if (suivi) for (const nom of CHAMPS) champs[nom].value = suivi[nom];
    dialogue.showModal();
    dialogue.focus();
  }

  function preRemplir() {
    const profil = extraireProfil(champs.partage.value);
    if (!profil) {
      message.textContent = "Collez un lien de réservation HTTPS. Vous pouvez aussi tout saisir à la main.";
      return;
    }
    champs.lien.value = profil.lien;
    for (const champ of ["nom", "ville", "specialite"]) {
      if (!champs[champ].value.trim() && profil[champ]) champs[champ].value = profil[champ].slice(0, champs[champ].maxLength);
    }
    champs.partage.value = "";
    message.textContent = profil.nom ? "Vérifiez les informations proposées à partir du lien." : "Lien repris. Renseignez les informations du praticien.";
  }

  vue.addEventListener("click", (evenement) => {
    const bouton = evenement.target.closest("[data-action-suivi]");
    if (!bouton) return;
    const action = bouton.dataset.actionSuivi;
    const suivi = suivis.find((courant) => courant.id === bouton.closest("[data-suivi]")?.dataset.suivi);
    if (action === "nouveau") ouvrir();
    else if (suivi && action === "modifier") ouvrir(suivi);
    else if (suivi && action === "agenda") {
      telechargerRappel(suivi);
      notifier("Importez le fichier dans votre agenda pour activer le rappel.");
    } else if (suivi && action === "effectue") {
      if (enregistrer(suivis.map((courant) => courant === suivi ? terminerRendezVous(courant) : courant))) notifier("Rendez-vous ajouté à l’historique.");
    }
  });

  formulaire.querySelector("#rdv-prefill").addEventListener("click", preRemplir);
  boutonSupprimer.addEventListener("click", async () => {
    const suivi = suivis.find((courant) => courant.id === idEdite);
    if (suivi && await confirmer(`Supprimer le suivi « ${suivi.nom} » et son historique ?`)) {
      if (enregistrer(suivis.filter((courant) => courant !== suivi))) dialogue.close();
    }
  });

  formulaire.addEventListener("submit", (evenement) => {
    evenement.preventDefault();
    const ancien = suivis.find((suivi) => suivi.id === idEdite);
    const saisie = Object.fromEntries(CHAMPS.map((nom) => [nom, champs[nom].value]));
    const [suivi] = normaliserSuivis([{ ...saisie, id: idEdite, historique: [...(ancien?.historique ?? []), champs.visitePassee.value] }]);
    if (!suivi || (saisie.lien.trim() && !suivi.lien)) {
      message.textContent = !suivi ? "Renseignez le nom du praticien ou du centre." : "Utilisez un lien commençant par https://.";
      return;
    }
    const nouveaux = ancien ? suivis.map((courant) => courant === ancien ? suivi : courant) : [...suivis, suivi];
    if (enregistrer(nouveaux)) dialogue.close();
  });

  return { afficher, lire: () => suivis, restaurer: enregistrer };
}
