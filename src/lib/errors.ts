/*
 * Les fonctions SQL levent des codes stables (MARKET_CLOSED, ...).
 * Ce module est le seul endroit qui les traduit pour l'utilisateur.
 * Tout ce qui n'est pas reconnu devient un message generique : on ne
 * laisse jamais fuir un message PostgreSQL vers l'interface.
 */

export const MESSAGES_FR: Record<string, string> = {
  INSUFFICIENT_FUNDS: "Solde insuffisant",
  MARKET_CLOSED: "Marché fermé",
  MARKET_NOT_FOUND: "Marché introuvable",
  MARKET_ALREADY_RESOLVED: "Marché déjà résolu",
  OUTCOME_NOT_FOUND: "Issue introuvable",
  OUTCOME_NOT_IN_MARKET: "Cette issue n’appartient pas à ce marché",
  INVALID_AMOUNT: "Montant invalide",
  INVALID_TRANSFER: "Mouvement invalide",
  MONTANT_INVALIDE: "Montant invalide",
  MONTANT_MINIMUM: "Mise minimum : 0,10 PCK",
  MONTANT_KC_INVALIDE: "Les transferts se font en KC coins entiers",
  SOLDE_KC_INSUFFISANT: "Pas assez de KC coins sur kcmaths",
  COMPTE_KC_INTROUVABLE: "Aucun compte kcmaths avec votre email",
  KCMATHS_REQUETE_INVALIDE: "Transfert refusé par kcmaths",
  KCMATHS_NON_CONFIGURE: "Transferts kcmaths indisponibles pour l’instant",
  NON_CONNECTE: "Session expirée, reconnectez-vous",
  NON_AUTORISE: "Accès refusé",
  IDENTIFIANTS_INVALIDES: "Email ou mot de passe incorrect",
  EMAIL_DEJA_UTILISE: "Cet email est déjà inscrit",
  PSEUDO_DEJA_UTILISE: "Ce pseudo est déjà pris",
  PSEUDO_INVALIDE: "Pseudo : 2 à 40 caractères",
  CODE_INVITATION_INVALIDE: "Code d’invitation invalide ou épuisé",
  COMPTE_EN_ATTENTE: "Compte en attente : un administrateur doit valider ton inscription avant ta première connexion",
  INSCRIPTION_EN_ATTENTE: "Compte créé ! Un administrateur doit le valider avant ta première connexion",
  COMPTE_REFUSE: "Ce compte a été refusé par un administrateur",
  INSCRIPTIONS_TROP_NOMBREUSES: "Trop d’inscriptions depuis ce réseau aujourd’hui, réessaie demain",
  MOT_DE_PASSE_COURT: "Mot de passe : 8 caractères minimum",
  CHAMPS_MANQUANTS: "Merci de remplir tous les champs",
  EMAIL_INVALIDE: "Adresse email invalide",
  REVISION_EXPIREE: "Cette carte a déjà été révisée ou la session a expiré. Rechargez la page.",
  NOTE_INVALIDE: "Note invalide",
  CARTE_INTROUVABLE: "Carte introuvable",
  CARTE_VIDE: "Le recto et le verso sont obligatoires",
  MOTIF_TROP_COURT: "Motif trop court",
  PAQUET_INTROUVABLE: "Paquet introuvable",
  TITRE_PAQUET: "Titre : 2 à 120 caractères",
  DOCUMENT_INTROUVABLE: "Document introuvable",
  TYPE_NON_AUTORISE: "Type de fichier non autorisé",
  FICHIER_TROP_GROS: "Fichier trop volumineux",
  QUOTA_DEPASSE: "Quota de stockage dépassé",
  ESPACE_INSUFFISANT: "Espace disque insuffisant sur le serveur",
  FICHIER_MANQUANT: "Aucun fichier fourni",
  MONTAGE_INVALIDE: "Montage invalide (3 minutes maximum)",
  VIDEO_INTROUVABLE: "Vidéo introuvable",
  COMMENTAIRE_INVALIDE: "Commentaire vide ou trop long (500 caractères)",
  APKG_INVALIDE: "Fichier .apkg illisible",
  APKG_TROP_RECENT: "Export Anki trop récent — cochez « compatible avec les anciennes versions » dans Anki",
  APKG_VIDE: "Ce paquet Anki ne contient aucune carte",
  SETTLEMENT_NOT_CONSERVED: "Règlement incohérent, opération annulée",
  ESCROW_NOT_EMPTY: "Règlement incohérent, opération annulée",
  MATIERE_INVALIDE: "Matière inconnue ou archivée",
  DOSSIER_INTROUVABLE: "Dossier introuvable",
  DOSSIER_NOM_INVALIDE: "Le nom du dossier doit faire entre 1 et 60 caractères",
  DOSSIER_EXISTANT: "Un dossier porte déjà ce nom à cet endroit",
  DOSSIER_TROP_PROFOND: "Les dossiers ne peuvent pas être imbriqués à plus de 4 niveaux",
  DOSSIER_CYCLE: "Un dossier ne peut pas être rangé dans lui-même",
  MATIERE_EN_DOUBLE: "Une matière porte déjà ce nom",
  PAS_ABONNE: "Abonnez-vous à ce paquet pour le réviser",
  GROUPE_INVALIDE: "Numéro de groupe de colles invalide",
  RETOUR_INVALIDE: "Message trop court (5 caractères minimum)",
  TOILET_TROP_TOT: "Doucement ! Un passage toutes les 3 minutes au maximum",
  TOILET_DEJA_PROUVE: "Ce passage a déjà sa photo",
  TOILET_LIEN_INVALIDE: "Ce lien secret ne fonctionne pas",
  PLACE_TROP_TOT: "Pas encore : attends la fin du délai avant ton prochain pixel",
  PLACE_DOUBLON: "Ce navigateur sert déjà à un compte banni de La Toile : ce compte est banni à son tour",
  PLACE_BANNI: "Un administrateur t’a retiré le droit de poser des pixels",
  PLACE_GELEE: "La toile est gelée par un administrateur",
  PLACE_INVALIDE: "Pixel ou couleur invalide",
  PROPOSITION_QUESTION: "Question trop courte (8 caractères minimum)",
  PROPOSITION_DESCRIPTION: "Précisez comment le pari sera tranché",
  PROPOSITION_DATE: "La fermeture doit être dans le futur",
  PROPOSITION_ISSUES: "De 2 à 10 issues, toutes différentes",
  PROPOSITIONS_TROP_NOMBREUSES: "Vous avez déjà 10 propositions en attente",
  RETOURS_TROP_NOMBREUX: "Trop de retours envoyés aujourd’hui, réessayez demain",
  ECHEANCE_INVALIDE: "Formulaire invalide",
  DATE_INVALIDE: "Date invalide",
  ECHEANCE_INTROUVABLE: "Échéance introuvable",
  COURS_CLE_INVALIDE: "Identifiant invalide (minuscules, chiffres et tirets)",
  CHAPITRE_INTROUVABLE: "Chapitre introuvable",
  APPAREIL_INVALIDE: "Appareil non reconnu pour les notifications",
  FREESTYLE_INVALIDE: "Enregistrement illisible ou trop long",
  FREESTYLE_INTROUVABLE: "Freestyle introuvable",
  BATTLE_INTROUVABLE: "Battle introuvable",
  BATTLE_PLEINE: "Cette battle a déjà 4 joueurs",
  BATTLE_LANCEE: "La battle est déjà lancée",
  BATTLE_DEJA_ENVOYE: "Tu as déjà envoyé ton freestyle pour cette battle",
  BEAT_INVALIDE: "Son illisible, ou réglages du beat invalides",
  BEAT_INTROUVABLE: "Ce beat n’existe plus",
  // En dernier : la recherche par sous-chaîne doit d'abord trouver les
  // codes précis (CARTE_INTROUVABLE, DOSSIER_INTROUVABLE…).
  INTROUVABLE: "Élément introuvable",
};

const MESSAGE_GENERIQUE = "Une erreur est survenue, réessayez";

/** Erreur applicative portant un code traduisible. */
export class ErreurMetier extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "ErreurMetier";
  }
}

/**
 * Traduit n'importe quelle exception en message francais affichable.
 * Reconnait les codes levés par nos fonctions SQL, y compris quand
 * PostgreSQL les enrobe ("ERROR: INSUFFICIENT_FUNDS").
 */
export function messageFr(err: unknown): string {
  // Code exact d'abord : « TYPE_NON_AUTORISE » contient « NON_AUTORISE »,
  // la recherche par sous-chaîne ci-dessous le prendrait pour un refus d'accès.
  if (err instanceof ErreurMetier && Object.hasOwn(MESSAGES_FR, err.code)) return MESSAGES_FR[err.code];
  const brut =
    err instanceof ErreurMetier
      ? err.code
      : err instanceof Error
        ? err.message
        : String(err ?? "");

  for (const [code, message] of Object.entries(MESSAGES_FR)) {
    if (brut.includes(code)) return message;
  }

  // Violations de contrainte connues, au cas ou une insertion directe
  // passerait a cote d'une fonction SQL.
  if (brut.includes("append-only") || brut.includes("definitifs")) {
    return "Les paris sont définitifs";
  }
  if (brut.includes("duplicate key")) {
    return "Opération déjà enregistrée";
  }
  return MESSAGE_GENERIQUE;
}

/**
 * Erreur attendue (saisie refusée, règle métier) plutôt que panne : une
 * ErreurMetier, ou une erreur SQL portant un de nos codes
 * (« ERROR: INSUFFICIENT_FUNDS » levé par place_bet…).
 */
export function estErreurAttendue(err: unknown): boolean {
  if (err instanceof ErreurMetier) return true;
  const brut = err instanceof Error ? err.message : String(err ?? "");
  return Object.keys(MESSAGES_FR).some((code) => brut.includes(code));
}
