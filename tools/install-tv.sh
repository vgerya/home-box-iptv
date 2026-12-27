#!/bin/bash
# Signs Home Box IPTV with your certificate and installs it on a Samsung TV (macOS, Linux).
#   bash install-tv.sh <TV address>            e.g. 192.168.1.20
# Optional: PROFILE=<certificate profile>  WGT=<path to HomeBoxIPTV.wgt>  TIZEN_STUDIO=<folder>
set -u
REF=7672cc88f3d41702ca437377c4682cab2411887f  # the version that passed acceptance
REPO=vgerya/home-box-iptv
APP=HmBoxIPTV1.HomeBoxIPTV

say() { printf '\n%s\n' "$*"; }
die() { printf '\nОшибка: %s\n' "$*" >&2; exit 1; }

IP="${1:-}"
[ -n "$IP" ] || die "укажите адрес телевизора, например: bash install-tv.sh 192.168.1.20"

STUDIO="${TIZEN_STUDIO:-$HOME/tizen-studio}"
SDB="$STUDIO/tools/sdb"
TIZEN="$STUDIO/tools/ide/bin/tizen"
[ -x "$SDB" ] && [ -x "$TIZEN" ] || die "не нашёл Tizen Studio в $STUDIO. Если она в другой папке: TIZEN_STUDIO=/путь bash install-tv.sh $IP"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say "1/4 Готовлю приложение"
if [ -n "${WGT:-}" ]; then
  [ -f "$WGT" ] || die "нет файла $WGT"
  cp "$WGT" "$WORK/HomeBoxIPTV.wgt"
else
  curl -fsSL "https://github.com/$REPO/archive/$REF.tar.gz" -o "$WORK/src.tgz" || die "не удалось скачать приложение с GitHub"
  mkdir "$WORK/src" && tar xzf "$WORK/src.tgz" -C "$WORK/src" --strip-components 1 || die "архив повреждён"
  (cd "$WORK/src/app" && zip -q -9 -r -X "$WORK/HomeBoxIPTV.wgt" . -x 'service/phone.html' -x '.*' -x '*/.*') || die "не удалось собрать пакет"
fi

say "2/4 Подключаюсь к телевизору $IP"
# Samsung sets describe themselves on port 8001: model, developer mode and the computer they accept
about() { curl -s --max-time "${2:-4}" "http://$1:8001/api/v2/" 2>/dev/null; }
field() { sed -n 's/.*"'"$1"'" *: *"\([^"]*\)".*/\1/p' | head -1; }
my_ip() {
  if command -v ipconfig >/dev/null 2>&1 && [ "$(uname)" = Darwin ]; then
    ipconfig getifaddr "$(route -n get "$1" 2>/dev/null | awk '/interface:/ { print $2 }')" 2>/dev/null
  else ip route get "$1" 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1; fi
}
link() {
  "$SDB" disconnect "$IP:26101" >/dev/null 2>&1    # drop a stale connection: it is listed but dead
  OUT="$("$SDB" connect "$IP" 2>&1)"; echo "$OUT"; sleep 1
  case "$OUT" in *failed*|*error*|*refused*) TV=""; return 1 ;; esac
  TV="$("$SDB" devices | awk -v ip="$IP:" 'index($1, ip) == 1 && $2 == "device" { print $3; exit }')"
  [ -n "$TV" ]
}
if ! link; then
  INFO="$(about "$IP")"; ME="$(my_ip "$IP")"
  if [ -z "$INFO" ] && [ -n "$ME" ]; then
    NET="${ME%.*}"; echo "По адресу $IP телевизора нет. Ищу в сети $NET.x, это несколько секунд"
    for i in $(seq 1 254); do
      ( about "$NET.$i" 3 | grep -qi '"modelName"' && echo "$NET.$i" >> "$WORK/found" ) &
    done; wait
    if [ -s "$WORK/found" ]; then
      while read -r a; do echo "  $a  $(about "$a" | field modelName)"; done < "$WORK/found"
      [ "$(wc -l < "$WORK/found")" -eq 1 ] || die "нашёл несколько телевизоров Samsung. Запустите команду ещё раз с нужным адресом из списка"
      IP="$(cat "$WORK/found")"; INFO="$(about "$IP")"; ME="$(my_ip "$IP")"; echo "Нашёл телевизор: $IP"
    fi
  fi
  [ -n "$INFO" ] || die "не нашёл телевизор в сети. Включите его, проверьте, что он и компьютер в одной домашней сети, и выключите VPN. На Mac: Системные настройки, Конфиденциальность и безопасность, Локальная сеть, включите Терминал"
  MODE="$(printf %s "$INFO" | field developerMode)"; HOST="$(printf %s "$INFO" | field developerIP)"
  [ "$MODE" != 0 ] || die "телевизор на месте ($IP), но режим разработчика выключен. Apps, наберите 12345, включите Developer mode, впишите ${ME:-адрес этого компьютера} и перезагрузите телевизор"
  if [ -n "$HOST" ] && [ -n "$ME" ] && [ "$HOST" != "$ME" ]; then
    die "телевизор на месте ($IP), но разрешает подключаться компьютеру $HOST, а адрес этого сейчас $ME. На телевизоре: Apps, наберите 12345, впишите $ME, нажмите OK и перезагрузите телевизор"
  fi
  echo "Телевизор на месте, пробую ещё раз"
  "$SDB" kill-server >/dev/null 2>&1; sleep 1; "$SDB" start-server >/dev/null 2>&1; sleep 1
  link || die "телевизор $IP на месте и разрешает этот компьютер, но не подключается. Удерживайте кнопку питания на пульте 5 секунд, пока телевизор не перезагрузится, и запустите команду снова"
fi
echo "Телевизор: $TV"

say "3/4 Подписываю"
PROFILES="$HOME/tizen-studio-data/profile/profiles.xml"
if [ -z "${PROFILE:-}" ] && [ -f "$PROFILES" ]; then
  PROFILE="$(sed -n 's/.*<profiles[^>]*active="\([^"]*\)".*/\1/p' "$PROFILES" | head -1)"
  # an update must have the same author as the installed app
  grep -q '<profile name="HomeBoxIPTV"' "$PROFILES" && PROFILE=HomeBoxIPTV
fi
if [ -z "${PROFILE:-}" ]; then
  PROFILE=HomeBoxIPTV
  echo "Сертификата нет, создаю новый: $PROFILE"
  printf 'Придумайте пароль для него, от 8 символов (при вводе не виден): '
  read -rs PASS < /dev/tty; echo
  [ "${#PASS}" -ge 8 ] || die "пароль короче 8 символов"
  "$TIZEN" certificate -a HomeBoxIPTV -p "$PASS" -f homebox-author || die "не удалось создать сертификат"
  "$TIZEN" security-profiles add -n "$PROFILE" -a "$HOME/tizen-studio-data/keystore/author/homebox-author.p12" -p "$PASS" || die "не удалось добавить профиль"
fi
echo "Профиль: $PROFILE"
mkdir "$WORK/signed"
"$TIZEN" package -t wgt -s "$PROFILE" -o "$WORK/signed" -- "$WORK/HomeBoxIPTV.wgt" || die "не удалось подписать. Другой профиль: PROFILE=имя bash install-tv.sh $IP"
SIGNED="$(ls "$WORK"/signed/*.wgt 2>/dev/null | head -1)"
[ -n "$SIGNED" ] || die "подписанный файл не появился"

say "4/4 Устанавливаю"
"$TIZEN" install -n "$SIGNED" -t "$TV" 2>&1 | tee "$WORK/log"
grep -qi 'successfully installed' "$WORK/log" || die "телевизор не принял приложение. Если выше написано про transfer, связь оборвалась: запустите команду ещё раз. Иначе пришлите текст выше"
"$TIZEN" run -p "$APP" -t "$TV" || true
say "Готово: Home Box IPTV на телевизоре. Наведите телефон на QR-код на экране."
