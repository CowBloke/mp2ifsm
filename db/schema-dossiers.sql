set client_encoding = 'UTF8';

-- =====================================================================
-- mp2ifsm.com — dossiers pour ranger les documents et les paquets.
--
-- S'applique après db/schema-etudes.sql. Rejouée à chaque déploiement :
-- tout est idempotent et additif (l'ancien build ignore les nouvelles
-- colonnes, un retour arrière reste possible).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema-dossiers.sql
-- =====================================================================

begin;

-- Une seule table pour les deux arborescences : `kind` les sépare, un
-- dossier de documents ne contient jamais de paquet et inversement.
-- La profondeur maximale (4) est vérifiée par le serveur.
create table if not exists dossier (
  id         bigserial primary key,
  kind       text not null check (kind in ('document','deck')),
  parent_id  bigint references dossier(id),
  -- Dossier racine : la matière est choisie. Sous-dossier : toujours
  -- celle du parent (le serveur la propage).
  subject_id smallint references subject(id),
  nom        text not null check (length(btrim(nom)) between 1 and 60),
  created_by uuid not null references app_user(id),
  created_at timestamptz not null default now(),
  constraint dossier_pas_son_propre_parent check (parent_id is distinct from id)
);
-- Deux dossiers frères ne portent pas le même nom (à la casse près).
create unique index if not exists dossier_nom_key
  on dossier (kind, coalesce(parent_id, 0), coalesce(subject_id, 0), lower(btrim(nom)));
create index if not exists dossier_parent_idx on dossier (parent_id);

-- Supprimer un dossier ne supprime jamais son contenu : le serveur
-- remonte d'abord le contenu d'un cran. set null est le filet de sécurité.
alter table deck     add column if not exists folder_id bigint references dossier(id) on delete set null;
alter table document add column if not exists folder_id bigint references dossier(id) on delete set null;
create index if not exists deck_folder_idx     on deck (folder_id);
create index if not exists document_folder_idx on document (folder_id) where deleted_at is null;

-- Une seule fois : range ce qui existait déjà. Rejouer ce bloc
-- ressusciterait des dossiers que la classe a depuis déplacés ou supprimés.
do $$
declare
  g record;
  racine bigint;
begin
  if exists (select 1 from migration_unique where nom = 'dossiers_initiaux') then
    return;
  end if;

  -- Paquets : un dossier par chapitre quand plusieurs paquets le partagent
  -- (« Chapitre 1 » : le cours de l'un, le paquet MP2I de l'autre).
  -- Un paquet seul reste directement dans sa matière.
  for g in
    select subject_id, lower(btrim(chapitre)) as cle, min(btrim(chapitre)) as chapitre,
           (array_agg(created_by order by id))[1] as auteur
      from deck
     where archived_at is null
     group by subject_id, lower(btrim(chapitre))
    having count(*) >= 2
  loop
    insert into dossier (kind, subject_id, nom, created_by)
      values ('deck', g.subject_id,
              left(case when g.chapitre ~ '^[0-9]+$' then 'Chapitre ' || g.chapitre
                        else g.chapitre end, 60),
              g.auteur)
      on conflict do nothing;
    update deck d
       set folder_id = (select f.id from dossier f
                         where f.kind = 'deck' and f.parent_id is null
                           and f.subject_id is not distinct from g.subject_id
                           and lower(btrim(f.nom)) = lower(btrim(
                                 case when g.chapitre ~ '^[0-9]+$' then 'Chapitre ' || g.chapitre
                                      else g.chapitre end)))
     where d.archived_at is null and d.subject_id is not distinct from g.subject_id
       and lower(btrim(d.chapitre)) = g.cle;
  end loop;

  -- Documents : un dossier par matière, un sous-dossier par chapitre.
  -- Sans matière, un document reste à la racine.
  for g in
    select d.subject_id, s.nom as matiere, (array_agg(d.uploaded_by order by d.id))[1] as auteur
      from document d join subject s on s.id = d.subject_id
     group by d.subject_id, s.nom
  loop
    insert into dossier (kind, subject_id, nom, created_by)
      values ('document', g.subject_id, left(g.matiere, 60), g.auteur)
      on conflict do nothing
      returning id into racine;
    if racine is null then
      select id into racine from dossier
       where kind = 'document' and parent_id is null and subject_id = g.subject_id
         and lower(btrim(nom)) = lower(btrim(left(g.matiere, 60)));
    end if;
    update document set folder_id = racine
     where subject_id = g.subject_id and chapitre is null;
  end loop;

  for g in
    select d.subject_id, lower(btrim(d.chapitre)) as cle, min(btrim(d.chapitre)) as chapitre,
           (array_agg(d.uploaded_by order by d.id))[1] as auteur
      from document d
     where d.subject_id is not null and d.chapitre is not null
     group by d.subject_id, lower(btrim(d.chapitre))
  loop
    select id into racine from dossier
     where kind = 'document' and parent_id is null and subject_id = g.subject_id
     order by id limit 1;
    insert into dossier (kind, parent_id, subject_id, nom, created_by)
      values ('document', racine, g.subject_id, left(g.chapitre, 60), g.auteur)
      on conflict do nothing;
    update document d
       set folder_id = (select f.id from dossier f
                         where f.kind = 'document' and f.parent_id = racine
                           and lower(btrim(f.nom)) = lower(btrim(left(g.chapitre, 60))))
     where d.subject_id = g.subject_id and lower(btrim(d.chapitre)) = g.cle;
  end loop;

  insert into migration_unique (nom) values ('dossiers_initiaux');
end $$;

commit;

-- ---------------------------------------------------------------------
-- J'aime sur les paquets et message d'accueil (3 novembre 2026).
-- Ajouté ici plutôt que dans un nouveau fichier : le script de build
-- installé ne rejoue que la liste de migrations connue.
-- ---------------------------------------------------------------------
begin;

create table if not exists deck_like (
  user_id    uuid   not null references app_user(id) on delete cascade,
  deck_id    bigint not null references deck(id)     on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, deck_id)
);
create index if not exists deck_like_deck_idx on deck_like (deck_id);
create index if not exists deck_created_idx on deck (created_at desc) where archived_at is null;

-- Message d'accueil : une seule ligne (id = 1), modifiable par un admin.
create table if not exists message_accueil (
  id         smallint primary key default 1 check (id = 1),
  texte      text not null default '' check (length(texte) <= 1000),
  updated_by uuid references app_user(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Notifications (bloc du 4 novembre 2026) : web push, « flash du jour ».
-- ---------------------------------------------------------------------

-- Clés VAPID du serveur, créées au premier besoin (une seule ligne).
create table if not exists push_cle (
  id         smallint primary key default 1 check (id = 1),
  publique   text not null,
  privee     text not null,
  created_at timestamptz not null default now()
);

-- Un abonnement par appareil (navigateur ou app installée).
create table if not exists push_abonnement (
  id          bigserial primary key,
  user_id     uuid not null references app_user(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  appareil    text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  echecs      smallint not null default 0
);
create index if not exists push_abonnement_user_idx on push_abonnement (user_id);

-- Préférences par membre. flash_repondu : la question du flash du jour
-- a été posée (oui ou non), la fenêtre ne revient plus.
create table if not exists notif_pref (
  user_id       uuid primary key references app_user(id) on delete cascade,
  flash         boolean not null default false,
  flash_repondu boolean not null default false,
  devoirs       boolean not null default true,
  messages      boolean not null default true,
  updated_at    timestamptz not null default now()
);

-- Rappel quotidien des fiches : heure choisie par le membre (Paris).
alter table notif_pref add column if not exists flash_heure smallint not null default 18
  check (flash_heure between 7 and 22);

-- Envois déjà faits (un par membre, genre et jour) : rejouer ne double rien.
create table if not exists notif_envoi (
  user_id  uuid not null references app_user(id) on delete cascade,
  genre    text not null check (genre in ('flash','devoirs','message')),
  cle      text not null,
  envoye_at timestamptz not null default now(),
  primary key (user_id, genre, cle)
);

commit;

-- ---------------------------------------------------------------------
-- Vidéos éducatives (bloc du 5 novembre 2026) : enregistrées dans l'app,
-- montées dans le navigateur, rendues par ffmpeg sur le serveur.
-- Fichiers dans STORAGE_ROOT/videos (noms aléatoires, 600).
-- ---------------------------------------------------------------------
begin;

create table if not exists video (
  id           bigserial primary key,
  auteur       uuid not null references app_user(id) on delete cascade,
  titre        text not null check (length(btrim(titre)) between 1 and 120),
  description  text not null default '' check (length(description) <= 1000),
  subject_id   smallint references subject(id) on delete set null,
  statut       text not null default 'traitement' check (statut in ('traitement','pret','echec')),
  -- Clips bruts en attente de rendu, supprimés ensuite.
  sources      text[] not null default '{}',
  montage      jsonb not null,
  storage_name text check (storage_name ~ '^[a-f0-9]{32}$'),
  poster_name  text check (poster_name ~ '^[a-f0-9]{32}$'),
  duree_ms     integer,
  -- Octets occupés (sources pendant le rendu, puis vidéo + couverture) : compte dans le quota.
  taille       bigint not null default 0,
  tentatives   smallint not null default 0,
  erreur       text,
  created_at   timestamptz not null default now(),
  pret_at      timestamptz
);
create index if not exists video_fil_idx on video (created_at desc) where statut = 'pret';
create index if not exists video_auteur_idx on video (auteur);

create table if not exists video_like (
  user_id    uuid   not null references app_user(id) on delete cascade,
  video_id   bigint not null references video(id)    on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index if not exists video_like_video_idx on video_like (video_id);

create table if not exists video_vue (
  user_id    uuid   not null references app_user(id) on delete cascade,
  video_id   bigint not null references video(id)    on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index if not exists video_vue_video_idx on video_vue (video_id);

create table if not exists video_commentaire (
  id         bigserial primary key,
  video_id   bigint not null references video(id)    on delete cascade,
  auteur     uuid   not null references app_user(id) on delete cascade,
  texte      text   not null check (length(btrim(texte)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists video_commentaire_video_idx on video_commentaire (video_id, created_at);

commit;

-- App iOS : un appareil par jeton APNs, à côté des abonnements Web Push
-- (bloc du 10 novembre 2026). Un jeton refusé par Apple est supprimé.
create table if not exists apns_appareil (
  id            bigserial primary key,
  user_id       uuid not null references app_user(id) on delete cascade,
  jeton         text not null unique check (jeton ~ '^[0-9a-f]{64,200}$'),
  environnement text not null check (environnement in ('sandbox', 'production')),
  created_at    timestamptz not null default now(),
  last_ok_at    timestamptz,
  echecs        smallint not null default 0
);
create index if not exists apns_appareil_user_idx on apns_appareil (user_id);

-- La Toile : toile de pixels partagée façon r/place (bloc du 12 novembre 2026).
-- place_log est l'historique complet (un pixel posé = une ligne, une action
-- de modération = une ligne par pixel modifié) ; son id sert de version aux
-- clients. place_pixel est l'état courant ; un pixel absent est blanc (0).
-- Toutes les écritures prennent le même verrou consultatif : les id
-- deviennent visibles dans l'ordre, un client ne saute aucun changement.
create table if not exists place_config (
  id              boolean primary key default true check (id),
  delai_secondes  integer not null default 300 check (delai_secondes between 0 and 86400),
  gelee           boolean not null default false
);
insert into place_config default values on conflict do nothing;

create table if not exists place_log (
  id       bigserial primary key,
  x        smallint not null check (x between 0 and 99),
  y        smallint not null check (y between 0 and 99),
  couleur  smallint not null check (couleur between 0 and 31),
  user_id  uuid references app_user(id) on delete set null,
  nature   text not null check (nature in ('pixel', 'admin')),
  -- Pixel retiré par un administrateur (vandalisme) : on l'ignore quand
  -- on cherche la couleur qu'avait un pixel avant lui.
  annule   boolean not null default false,
  cree_le  timestamptz not null default now()
);
create index if not exists place_log_xy_idx   on place_log (x, y, id desc);
create index if not exists place_log_user_idx on place_log (user_id, cree_le desc);

create table if not exists place_pixel (
  x        smallint not null,
  y        smallint not null,
  couleur  smallint not null,
  log_id   bigint not null references place_log(id),
  primary key (x, y)
);

create table if not exists place_joueur (
  user_id       uuid primary key references app_user(id) on delete cascade,
  dernier_pose  timestamptz,
  banni         boolean not null default false
);

-- Recharge par lots (bloc du 17 novembre 2026) : chaque membre dispose de
-- `pixels_par_recharge` pixels ; le délai part du premier pixel du lot
-- (place_joueur.dernier_pose) et, une fois écoulé, le lot entier revient.
-- poses_cycle compte les pixels déjà posés dans le lot en cours.
alter table place_config add column if not exists
  pixels_par_recharge integer not null default 1 check (pixels_par_recharge between 1 and 1000);
alter table place_joueur add column if not exists
  poses_cycle integer not null default 0;

-- Comptes validés par un administrateur et traces anti-doublons
-- (bloc du 17 novembre 2026, après une vague de bots sur La Toile).
-- Une inscription crée un compte « en_attente » ; seul un compte « actif »
-- peut se connecter. Les comptes existants restent actifs.
do $$ begin
  create type statut_compte as enum ('actif', 'en_attente', 'refuse');
exception when duplicate_object then null; end $$;
alter table app_user add column if not exists statut statut_compte not null default 'actif';
alter table app_user add column if not exists inscription_ip text;
alter table app_user add column if not exists inscription_appareil text;
alter table app_user add column if not exists valide_par uuid references app_user(id) on delete set null;
alter table app_user add column if not exists valide_le timestamptz;
create index if not exists app_user_statut_idx on app_user (statut) where statut <> 'actif';
create index if not exists app_user_inscription_ip_idx on app_user (inscription_ip, created_at);

-- IP (en-tête Cloudflare) et appareil (cookie aléatoire mp2_appareil) vus
-- pour chaque compte : deux comptes qui partagent un appareil sont très
-- probablement la même personne ; une IP partagée peut être le wifi du lycée.
create table if not exists compte_trace (
  user_id  uuid not null references app_user(id) on delete cascade,
  nature   text not null check (nature in ('ip', 'appareil')),
  valeur   text not null check (length(valeur) between 1 and 100),
  premier  timestamptz not null default now(),
  dernier  timestamptz not null default now(),
  primary key (user_id, nature, valeur)
);
create index if not exists compte_trace_valeur_idx on compte_trace (nature, valeur);

-- La Toile : le lot de pixels est aussi compté par appareil, pour qu'un
-- second compte sur le même navigateur ne double pas la cadence.
create table if not exists place_appareil (
  appareil      text primary key check (length(appareil) between 1 and 100),
  dernier_pose  timestamptz,
  poses_cycle   integer not null default 0
);

-- MP2I Freestyle (bloc du 7 décembre 2026) : freestyles enregistrés sur une
-- instrumentale avec un mot imposé par mesure. Le fichier (voix mixée sur
-- le beat, AAC) est dans STORAGE_ROOT/freestyle et compte dans le quota.
-- Privé tant que publie_at est nul ; une battle réunit jusqu'à 4 joueurs
-- sur le même beat et les mêmes mots.
create table if not exists freestyle_battle (
  id          bigserial primary key,
  code        text not null unique check (code ~ '^[A-Z0-9]{4}$'),
  hote        uuid not null references app_user(id) on delete cascade,
  theme       text not null check (theme in ('aleatoire','maths','physique','info')),
  beat        text not null check (beat ~ '^[a-z0-9]{1,20}$'),
  mesures     smallint not null check (mesures between 8 and 32 and mesures % 2 = 0),
  mots        text[] not null,
  depart      timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists freestyle_battle_joueur (
  battle_id  bigint not null references freestyle_battle(id) on delete cascade,
  user_id    uuid   not null references app_user(id) on delete cascade,
  rejoint_at timestamptz not null default now(),
  -- Micro ouvert et beat chargé : le lancement de l'hôte le fera partir.
  pret       boolean not null default false,
  primary key (battle_id, user_id)
);
create index if not exists freestyle_battle_joueur_user_idx on freestyle_battle_joueur (user_id);

create table if not exists freestyle (
  id           bigserial primary key,
  auteur       uuid not null references app_user(id) on delete cascade,
  battle_id    bigint references freestyle_battle(id) on delete set null,
  theme        text not null check (theme in ('aleatoire','maths','physique','info')),
  beat         text not null check (beat ~ '^[a-z0-9]{1,20}$'),
  mesures      smallint not null check (mesures between 8 and 32 and mesures % 2 = 0),
  mots         text[] not null,
  storage_name text not null check (storage_name ~ '^[a-f0-9]{32}$'),
  duree_ms     integer not null,
  taille       bigint not null default 0,
  publie_at    timestamptz,
  created_at   timestamptz not null default now()
);
create unique index if not exists freestyle_battle_auteur_idx on freestyle (battle_id, auteur) where battle_id is not null;
create index if not exists freestyle_publie_idx on freestyle (publie_at desc) where publie_at is not null;
create index if not exists freestyle_auteur_idx on freestyle (auteur);

create table if not exists freestyle_like (
  user_id      uuid   not null references app_user(id) on delete cascade,
  freestyle_id bigint not null references freestyle(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (user_id, freestyle_id)
);
create index if not exists freestyle_like_freestyle_idx on freestyle_like (freestyle_id);

-- MP2I Freestyle, beats perso (bloc du 8 décembre 2026) : instrumentales
-- importées ou enregistrées par un membre, visibles de toute la classe.
-- Tempo et premier temps détectés dans le navigateur ; le fichier (AAC,
-- 35 mesures depuis le premier temps du décompte, comme public/freestyle)
-- est dans STORAGE_ROOT/freestyle et compte dans le quota. Clé « u<id> »
-- dans freestyle.beat et freestyle_battle.beat.
create table if not exists freestyle_beat (
  id           bigserial primary key,
  auteur       uuid not null references app_user(id) on delete cascade,
  titre        text not null check (char_length(titre) between 1 and 60),
  bpm          numeric(5,2) not null check (bpm between 50 and 200),
  storage_name text not null unique check (storage_name ~ '^[a-f0-9]{32}$'),
  taille       bigint not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists freestyle_beat_auteur_idx on freestyle_beat (auteur);
