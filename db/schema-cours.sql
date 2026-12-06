-- Rubrique Cours : chapitres, PDF (cours, corrigés, DM), texte des pages
-- pour la recherche, et paquets de fiches proposés par chapitre.
-- Le contenu est publié par une source externe authentifiée (COURS_TOKEN,
-- route /api/cours/publier) ; les membres le lisent seulement.
-- Migration additive et rejouable.

create table if not exists cours_chapitre (
  id          bigserial primary key,
  -- Identifiant stable choisi par la source (« maths-ch6 ») : republier met à jour.
  cle         text not null unique check (cle ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  subject_id  smallint references subject(id) on delete set null,
  numero      smallint check (numero between 0 and 999),
  titre       text not null check (length(btrim(titre)) between 1 and 160),
  resume      text not null default '' check (length(resume) <= 2000),
  position    integer not null default 0,
  updated_at  timestamptz not null default now()
);

create table if not exists cours_fichier (
  id           bigserial primary key,
  chapitre_id  bigint not null references cours_chapitre(id) on delete cascade,
  cle          text not null check (cle ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  genre        text not null check (genre in ('cours', 'correction', 'dm', 'td', 'autre')),
  titre        text not null check (length(btrim(titre)) between 1 and 160),
  storage_name text not null check (storage_name ~ '^[a-f0-9]{32}$'),
  taille       bigint not null check (taille > 0),
  sha256       bytea not null,
  pages        integer not null default 0 check (pages >= 0),
  position     integer not null default 0,
  updated_at   timestamptz not null default now(),
  unique (chapitre_id, cle)
);

-- Une ligne par page : la recherche renvoie la page exacte à ouvrir.
create table if not exists cours_page (
  fichier_id bigint not null references cours_fichier(id) on delete cascade,
  numero     integer not null check (numero >= 1),
  texte      text not null,
  recherche  tsvector generated always as (to_tsvector('french', texte)) stored,
  primary key (fichier_id, numero)
);
create index if not exists cours_page_recherche_idx on cours_page using gin (recherche);

create table if not exists cours_paquet (
  chapitre_id bigint not null references cours_chapitre(id) on delete cascade,
  deck_id     bigint not null references deck(id) on delete cascade,
  position    integer not null default 0,
  primary key (chapitre_id, deck_id)
);

-- 6 décembre 2026 : PDF hébergés par mbny.fr. La synchronisation
-- (src/lib/cours-mbny.ts) recopie le catalogue et le texte des pages ;
-- le PDF reste là-bas et /api/cours/fichier le relaie (avec un cache).
-- origine = chemin du PDF chez mbny.fr ; null = PDF stocké ici (storage_name).
alter table cours_fichier alter column storage_name drop not null;
alter table cours_fichier add column if not exists origine text;
create unique index if not exists cours_fichier_origine_idx on cours_fichier (origine);
alter table cours_fichier drop constraint if exists cours_fichier_stockage_check;
alter table cours_fichier add constraint cours_fichier_stockage_check
  check ((storage_name is null) <> (origine is null));
-- Chapitre créé par la synchronisation : elle le met à jour et le retire
-- quand il ne contient plus rien. Les chapitres publiés à la main restent intouchés.
alter table cours_chapitre add column if not exists synchronise boolean not null default false;

-- 6 décembre 2026 : paquets de cartes venus de mbny.fr (chapitres de maths et
-- paquets intégrés de l'appli Révisions), synchronisés par src/lib/paquets-mbny.ts.
-- deck.origine = clé du paquet là-bas ; card.anki_guid = identifiant de la carte
-- dans Révisions ; card.origine_empreinte = empreinte de la carte telle que
-- mbny.fr l'a publiée : une correction faite ici n'est remplacée que si la
-- carte change là-bas.
alter table deck add column if not exists origine text;
create unique index if not exists deck_origine_idx on deck (origine);
alter table deck add column if not exists origine_empreinte text;
alter table card add column if not exists origine_empreinte text;
