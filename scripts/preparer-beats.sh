#!/bin/bash
# MP2I Freestyle : refait public/freestyle/<cle>.m4a depuis Wikimedia Commons.
#
# Pour chaque instrumentale : tempo et grille mesurés une fois (flux
# spectral + peigne, sans dérive mesurable sur toute la durée), « t0 » est
# le premier temps d'une mesure, « entree » le numéro de la mesure où entre
# la batterie. Le fichier commence une mesure avant (décompte), dure
# 35 mesures, finit en fondu sur 1,5 mesure, volume ramené à -16 LUFS.
#
#   scripts/preparer-beats.sh /dossier/temporaire
set -euo pipefail
tmp=${1:?dossier temporaire}
dest=$(cd "$(dirname "$0")/.." && pwd)/public/freestyle
mkdir -p "$tmp" "$dest"

prep() {
  local cle=$1 url=$2 bpm=$3 t0=$4 entree=$5
  local src="$tmp/$cle.src"
  [ -s "$src" ] || { curl -fsSL -A "mp2ifsm-freestyle/1.0" -o "$src" "$url"; sleep 5; }
  local mesure debut duree fondu
  mesure=$(python3 -c "print(240/$bpm)")
  debut=$(python3 -c "print(round($t0+($entree-1)*$mesure,4))")
  duree=$(python3 -c "print(round(35*$mesure,4))")
  fondu=$(python3 -c "print(round(33.5*$mesure,4))")
  local i gain
  i=$(ffmpeg -nostats -hide_banner -ss "$debut" -t "$duree" -i "$src" -af ebur128 -f null - 2>&1 \
      | grep -E '^\s+I:' | tail -1 | awk '{print $2}')
  gain=$(python3 -c "print(round(-16-($i),2))")
  ffmpeg -v error -y -i "$src" -ss "$debut" -t "$duree" \
    -af "volume=${gain}dB,alimiter=limit=0.89:level=false,afade=t=out:st=$fondu:d=$(python3 -c "print(1.5*$mesure)")" \
    -ar 44100 -ac 2 -c:a aac -b:a 160k -movflags +faststart "$dest/$cle.m4a"
  chmod 644 "$dest/$cle.m4a"
  echo "$cle : début $debut s, gain $gain dB"
}

C=https://upload.wikimedia.org/wikipedia/commons
prep gangsta  "$C/1/10/Friendly_Evil_Gangsta_Synth_Hip_Hop.ogg"                          80 2.914 3
prep cookup1  "$C/e/eb/JBlanked_-_02_-_Beat_Cook_Up_1_ft_Bastardboy_Production.ogg"      84 2.795 6
prep cookup3  "$C/8/8f/JBlanked_-_03_-_Beat_Cook_Up_3.ogg"                               84 2.799 7
prep cookup5  "$C/2/21/JBlanked_-_05_-_Beat_Cook_Up_5.ogg"                               80 1.812 7
prep cookup4  "$C/8/8c/JBlanked_-_08_-_Beat_Cook_Up_4.ogg"                               85 2.618 1
prep piano    "$C/f/f7/Simple_Piano_On_Hip_Hop_Beat_%28Antti_Luode%29.mp3"                93 1.229 4
prep hophip   "$C/2/27/Hop_Hip_Beat_%28Antti_Luode%29.mp3"                                86 2.729 1
prep calm     "$C/9/97/Soulker_-_Calm_%28Cloud_Rap_Instrumental%29.opus"                  60 3.940 3
prep clouds   "$C/d/d7/Soulker_-_Clouds_%28Cloud_Rap_Instrumental%29.opus"                63 3.737 4
prep memories "$C/5/51/Soulker_-_Memories_%28Cloud_Rap_Instrumental_Xavier_Wulf_Type_Beat%29.opus" 70 3.355 3
