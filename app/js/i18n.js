/* Home Box IPTV: interface strings and formatting. */
(function () {
  'use strict';
  var HB = window.HB = window.HB || {};

  var RU = {
    all: 'Все каналы', fav: 'Избранное', recent: 'Недавние', nogroup: 'Без группы',
    search: 'Поиск', playlists: 'Плейлисты', settings: 'Настройки', settingsTitle: 'Плейлисты и настройки',
    minLeft: 'ещё {n} мин', hLeft: 'ещё {h} ч {n} мин', next: 'Далее', noEpg: 'Программы нет',
    noEpgText: 'Для этого канала телепрограмма не найдена. Смотреть это не мешает.',
    noDesc: 'Описания к этой передаче нет.',
    favAdd: 'В избранное', favDel: 'Убрать из избранного', favAdded: 'Добавлено в избранное', favRemoved: 'Убрано из избранного',
    sort: 'Порядок', sortNum: 'По номерам', sortName: 'По алфавиту', sortToast: 'Каналы по алфавиту', sortToastNum: 'Каналы по номерам',
    reorder: 'Переставить', reorderOn: 'Двигайте канал кнопками вверх и вниз', done: 'Готово', holdOk: 'Удерживать OK',
    emptyFav: 'Здесь будут любимые каналы', emptyFavText: 'Удерживайте OK на канале или нажмите жёлтую кнопку, и он появится в этом списке.',
    emptyRecent: 'Вы пока ничего не смотрели', emptyRecentText: 'Каналы, которые вы открывали, соберутся здесь.',
    emptyGroup: 'В этой группе нет каналов', emptyGroupText: 'Обновите плейлист или выберите другую группу.',
    loadingCh: 'Включаем', buffering: 'Подгружаем', reconnect: 'Подключаемся снова, попытка {n}', ended: 'Передача закончилась',
    errTitle: 'Канал не отвечает', errText: 'Возможно, он временно выключен.', errRetry: 'Нажмите OK, чтобы повторить, или переключите канал.',
    fullscreen: 'На весь экран', watch: 'Смотреть', details: 'Описание', neighbours: 'Соседние каналы', menu: 'Звук и экран',
    playingNow: 'Включён', close: 'Закрыть', cancel: 'Отмена', noChannel: 'Такого канала нет',
    audio: 'Звуковая дорожка', subs: 'Субтитры', subsOff: 'Выключены', aspect: 'Формат экрана', fit: 'Целиком', fill: 'Растянуть', zoom: 'Приблизить', track: 'Дорожка {n}',
    typeToFind: 'Название или номер', recentHere: 'Недавно смотрели', found: 'Найдено: {n}', nothing: 'Ничего не нашлось',
    nothingText: 'Попробуйте первые буквы названия или номер канала. Русскую и английскую раскладку поиск понимает сам.',
    startSearch: 'Начните набирать название', startSearchText: 'Каналы появятся здесь сразу, с первой буквы.',
    space: 'Пробел', erase: 'Стереть', clear: 'Очистить', layout: 'Раскладка',
    addTitle: 'Добавьте плейлист с телефона', step1: 'Подключите телефон к той же сети Wi-Fi, что и телевизор.',
    step2: 'Наведите камеру на код и откройте ссылку.', step3: 'Вставьте адрес плейлиста, логин или выберите файл.',
    orOpen: 'Или откройте в браузере телефона', code: 'Код', waitPhone: 'Ждём телефон', phoneHere: 'Телефон на связи. Отправьте плейлист.',
    linkStarting: 'Готовим подключение', linkNone: 'Не получилось подготовить подключение с телефона. Введите адрес плейлиста пультом.',
    linkRetry: 'Попробовать ещё раз', typeOnTv: 'Ввести на телевизоре', loadingPl: 'Загружаем плейлист', loadingList: 'Открываем каналы', readyPl: 'Готово: {n}',
    urlTitle: 'Адрес плейлиста', urlHint: 'Ссылка на файл M3U или M3U8 от вашего провайдера', nameTitle: 'Название плейлиста', myPlaylist: 'Мой плейлист',
    urlBad: 'Адрес должен начинаться с http:// или https://', simulate: 'Отправить плейлист, как с телефона',
    addPlaylist: 'Добавить плейлист', addFromPhone: 'С телефона по QR-коду или вручную', refresh: 'Обновить', rename: 'Переименовать', remove: 'Удалить', open: 'Открыть',
    removeQ: 'Удалить «{name}»?', removeText: 'Каналы этого плейлиста исчезнут с телевизора. Сам файл у провайдера останется.',
    removed: 'Плейлист удалён', refreshed: 'Плейлист обновлён: {n}', updatedAt: 'обновлён {t}', active: 'Открыт', today: 'сегодня в {t}',
    language: 'Язык', clock: 'Часы', h24: '24 часа', h12: '12 часов', order: 'Порядок каналов', about: 'О приложении',
    aboutText: 'Home Box IPTV показывает каналы из плейлистов, которые вы добавили сами. В приложении нет своих каналов и ссылок на них.',
    exitQ: 'Выйти из Home Box IPTV?', exit: 'Выйти', stay: 'Остаться',
    failed: 'Плейлист не загрузился', fixUrl: 'Исправить адрес', tryAgain: 'Повторить',
    E_NET: 'Телевизор не смог открыть адрес. Проверьте интернет и ссылку.', E_401: 'Сервер просит логин. Проверьте логин и пароль у провайдера.',
    E_403: 'Сервер отказал в доступе. Возможно, подписка закончилась.', E_404: 'По этому адресу ничего нет. Проверьте ссылку.',
    E_HTTP: 'Сервер ответил ошибкой {c}. Попробуйте позже.', E_TIMEOUT: 'Сервер слишком долго не отвечает. Попробуйте позже.',
    E_EMPTY: 'В этом плейлисте нет каналов.', E_NOT_M3U: 'По этому адресу не плейлист, а другая страница. Нужна ссылка на файл M3U.',
    offline: 'Нет интернета', page: 'Листать', columns: 'Колонки', back: 'Назад', demoNote: 'Это демо: каналы и программа выдуманы.'
  };
  var EN = {
    all: 'All channels', fav: 'Favourites', recent: 'Recent', nogroup: 'No group',
    search: 'Search', playlists: 'Playlists', settings: 'Settings', settingsTitle: 'Playlists and settings',
    minLeft: '{n} min left', hLeft: '{h} h {n} min left', next: 'Next', noEpg: 'No programme guide',
    noEpgText: 'No guide was found for this channel. You can still watch it.',
    noDesc: 'There is no description for this programme.',
    favAdd: 'Add to favourites', favDel: 'Remove from favourites', favAdded: 'Added to favourites', favRemoved: 'Removed from favourites',
    sort: 'Order', sortNum: 'By number', sortName: 'By name', sortToast: 'Channels sorted by name', sortToastNum: 'Channels sorted by number',
    reorder: 'Rearrange', reorderOn: 'Move the channel with up and down', done: 'Done', holdOk: 'Hold OK',
    emptyFav: 'Your favourite channels go here', emptyFavText: 'Hold OK on a channel or press the yellow button to add it to this list.',
    emptyRecent: 'You have not watched anything yet', emptyRecentText: 'Channels you open will be collected here.',
    emptyGroup: 'This group has no channels', emptyGroupText: 'Refresh the playlist or choose another group.',
    loadingCh: 'Tuning in', buffering: 'Buffering', reconnect: 'Reconnecting, attempt {n}', ended: 'The broadcast has ended',
    errTitle: 'The channel is not responding', errText: 'It may be switched off for now.', errRetry: 'Press OK to try again, or change the channel.',
    fullscreen: 'Full screen', watch: 'Watch', details: 'Description', neighbours: 'Nearby channels', menu: 'Sound and picture',
    playingNow: 'On now', close: 'Close', cancel: 'Cancel', noChannel: 'No such channel',
    audio: 'Audio track', subs: 'Subtitles', subsOff: 'Off', aspect: 'Picture size', fit: 'Fit', fill: 'Stretch', zoom: 'Zoom', track: 'Track {n}',
    typeToFind: 'Name or number', recentHere: 'Watched recently', found: 'Found: {n}', nothing: 'Nothing found',
    nothingText: 'Try the first letters of the name or the channel number. Search understands both keyboard layouts.',
    startSearch: 'Start typing a name', startSearchText: 'Channels appear here from the first letter.',
    space: 'Space', erase: 'Erase', clear: 'Clear', layout: 'Layout',
    addTitle: 'Add a playlist from your phone', step1: 'Connect the phone to the same Wi-Fi network as the TV.',
    step2: 'Point the camera at the code and open the link.', step3: 'Paste the playlist address, enter a login or choose a file.',
    orOpen: 'Or open in the phone browser', code: 'Code', waitPhone: 'Waiting for the phone', phoneHere: 'Phone connected. Send the playlist.',
    linkStarting: 'Preparing the connection', linkNone: 'The phone connection could not be prepared. Enter the playlist address with the remote.',
    linkRetry: 'Try again', typeOnTv: 'Type on the TV', loadingPl: 'Loading the playlist', loadingList: 'Opening channels', readyPl: 'Done: {n}',
    urlTitle: 'Playlist address', urlHint: 'Link to an M3U or M3U8 file from your provider', nameTitle: 'Playlist name', myPlaylist: 'My playlist',
    urlBad: 'The address must start with http:// or https://', simulate: 'Send a playlist as if from a phone',
    addPlaylist: 'Add a playlist', addFromPhone: 'From the phone by QR code, or by hand', refresh: 'Refresh', rename: 'Rename', remove: 'Delete', open: 'Open',
    removeQ: 'Delete “{name}”?', removeText: 'Its channels will disappear from the TV. The file stays with your provider.',
    removed: 'Playlist deleted', refreshed: 'Playlist refreshed: {n}', updatedAt: 'updated {t}', active: 'Open', today: 'today at {t}',
    language: 'Language', clock: 'Clock', h24: '24-hour', h12: '12-hour', order: 'Channel order', about: 'About',
    aboutText: 'Home Box IPTV plays channels from playlists you add yourself. The app contains no channels and no links to them.',
    exitQ: 'Exit Home Box IPTV?', exit: 'Exit', stay: 'Stay',
    failed: 'The playlist did not load', fixUrl: 'Correct the address', tryAgain: 'Try again',
    E_NET: 'The TV could not open the address. Check the internet connection and the link.', E_401: 'The server asks for a login. Check the login and password with your provider.',
    E_403: 'The server refused access. The subscription may have ended.', E_404: 'There is nothing at this address. Check the link.',
    E_HTTP: 'The server answered with error {c}. Try again later.', E_TIMEOUT: 'The server is taking too long to answer. Try again later.',
    E_EMPTY: 'This playlist has no channels.', E_NOT_M3U: 'This address is a web page, not a playlist. A link to an M3U file is needed.',
    offline: 'No internet', page: 'Page', columns: 'Columns', back: 'Back', demoNote: 'This is a demo: channels and programmes are invented.'
  };

  var lang = 'ru', h12 = false;
  function two(n) { return (n < 10 ? '0' : '') + n; }

  var i18n = HB.i18n = {
    get lang() { return lang; },
    get h12() { return h12; },
    detect: function () {
      var l = '';
      try { l = (window.tizen && tizen.systeminfo && navigator.language) || navigator.language || ''; } catch (e) {}
      l = String(l).toLowerCase().slice(0, 2);
      return !l || /^(ru|uk|be|kk)$/.test(l) ? 'ru' : 'en';
    },
    set: function (l) { lang = l === 'en' ? 'en' : 'ru'; document.documentElement.lang = lang; },
    setClock: function (v) { h12 = v === 'h12'; },
    t: function (k, p) {
      var s = (lang === 'en' ? EN : RU)[k];
      if (s === undefined) s = k;
      if (p) s = s.replace(/\{(\w+)\}/g, function (m, n) { return p[n] === undefined ? '' : String(p[n]); });
      return s;
    },
    num: function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'); },
    channels: function (n) {
      var w;
      if (lang === 'en') w = n === 1 ? 'channel' : 'channels';
      else { var a = n % 10, b = n % 100; w = a === 1 && b !== 11 ? 'канал' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'канала' : 'каналов'; }
      return i18n.num(n) + '\u00a0' + w;
    },
    time: function (ms) {
      var d = new Date(ms), h = d.getHours();
      if (h12) return (h % 12 || 12) + ':' + two(d.getMinutes()) + (h < 12 ? ' am' : ' pm');
      return two(h) + ':' + two(d.getMinutes());
    },
    span: function (p) { return i18n.time(p.start) + ' – ' + i18n.time(p.stop); },
    left: function (ms) {
      var m = Math.max(1, Math.round(ms / 60000));
      return m < 60 ? i18n.t('minLeft', { n: m }) : i18n.t('hLeft', { h: Math.floor(m / 60), n: m % 60 });
    },
    when: function (ms) {
      var d = new Date(ms), n = new Date();
      if (d.toDateString() === n.toDateString()) return i18n.t('today', { t: i18n.time(ms) });
      return two(d.getDate()) + '.' + two(d.getMonth() + 1) + ' ' + i18n.time(ms);
    },
    error: function (code) {
      code = String(code || 'NET');
      var m = /^HTTP_(\d+)/.exec(code);
      if (m) return /^(401|403|404)$/.test(m[1]) ? i18n.t('E_' + m[1]) : i18n.t('E_HTTP', { c: m[1] });
      return RU['E_' + code] ? i18n.t('E_' + code) : i18n.t('E_NET');
    }
  };
})();
