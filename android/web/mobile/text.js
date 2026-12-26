/* Words that only the touch interface needs; everything else comes from HB.i18n. */
(function () {
  'use strict';
  var HB = window.HB, M = window.HB.m = { screens: {} };
  var RU = {
    tabChannels: 'Каналы', showCtl: 'Показать управление', hideCtl: 'Скрыть управление', expand: 'На весь экран', collapse: 'Свернуть', prev: 'Предыдущий канал', nextCh: 'Следующий канал', play: 'Включить', pause: 'Пауза',
    more: 'Ещё', allDay: 'Вся программа', guide: 'Программа передач', channelNo: 'Канал {n}', noGuide: 'Для этого канала программа не найдена. Смотреть это не мешает.',
    tapToPlay: 'Нажмите, чтобы включить', errTap: 'Нажмите, чтобы повторить', favHint: 'Нажмите на сердечко у канала, и он появится здесь.',
    edit: 'Переставить', editHint: 'Потяните канал за ручку справа', up: 'Выше', down: 'Ниже', searchHint: 'Название или номер канала', menuOf: 'Действия с каналом {name}', drag: 'Переместить {name}',
    add: 'Добавить плейлист', addShort: 'Добавить', welcome: 'Ваши каналы в одном месте', welcomeText: 'Добавьте плейлист от провайдера: ссылку, логин или файл.',
    paste: 'Вставить из буфера', pasteEmpty: 'В буфере нет текста. Скопируйте ссылку в сообщении от провайдера.', tabLink: 'Ссылка', tabLogin: 'Логин', tabFile: 'Файл',
    linkLabel: 'Ссылка на плейлист', linkPlace: 'Можно вставить всё сообщение от провайдера', server: 'Адрес сервера', user: 'Логин', pass: 'Пароль', showPass: 'Показать пароль', hidePass: 'Скрыть пароль',
    extra: 'Название и программа передач', plName: 'Название плейлиста', plNamePlace: 'Например, Домашний', epg: 'Ссылка на программу передач', epgPlace: 'Обычно не нужна',
    gotLink: 'Нашли ссылку: {h}', gotLogin: 'Нашли логин для {h}', gotText: 'Это сам плейлист, добавим его целиком', noLink: 'В этом тексте нет ссылки', filled: 'Заполнили из вашего сообщения. Проверьте и добавляйте.',
    needLink: 'Вставьте ссылку на плейлист', needLogin: 'Заполните адрес, логин и пароль', badServer: 'Проверьте адрес сервера', needFile: 'Выберите файл плейлиста',
    pick: 'Выбрать файл', pickSub: 'M3U или M3U8, до 60 МБ', pickOther: 'Нажмите, чтобы выбрать другой', tooBig: 'Файл больше 60 МБ. Выберите файл меньше.', loadLong: 'Большой плейлист может занять до минуты',
    order: 'Порядок каналов', clearField: 'Очистить поле', ready: 'Плейлист открыт: {n}', sound: 'Звук и экран', neighbours: 'Соседние каналы', swipeNext: 'Дальше', swipePrev: 'Назад',
    offline: 'Нет интернета', shared: 'Ссылка из другого приложения', aboutTitle: 'О приложении', version: 'Версия {v}', save: 'Сохранить', nowOn: 'Сейчас включён', emptySearch: 'Ищите по названию или номеру',
    E_NET: 'Не получилось открыть адрес. Проверьте интернет и ссылку.', E_TOO_BIG: 'Плейлист слишком большой. Попросите у провайдера версию меньше.', E_BUSY: 'Телефон сейчас занят. Попробуйте через минуту.',
    E_FORMAT: 'Телефон не умеет показывать этот формат.', E_PLAYER: 'Не получилось показать этот канал.', E_NO_SOURCE: 'Этот плейлист загружен из файла. Чтобы обновить его, добавьте новый файл.'
  };
  var EN = {
    tabChannels: 'Channels', showCtl: 'Show controls', hideCtl: 'Hide controls', expand: 'Full screen', collapse: 'Minimise', prev: 'Previous channel', nextCh: 'Next channel', play: 'Play', pause: 'Pause',
    more: 'More', allDay: 'Full schedule', guide: 'TV guide', channelNo: 'Channel {n}', noGuide: 'No guide was found for this channel. You can still watch it.',
    tapToPlay: 'Tap to play', errTap: 'Tap to try again', favHint: 'Tap the heart next to a channel and it will appear here.',
    edit: 'Rearrange', editHint: 'Drag a channel by the handle on the right', up: 'Move up', down: 'Move down', searchHint: 'Channel name or number', menuOf: 'Actions for {name}', drag: 'Move {name}',
    add: 'Add a playlist', addShort: 'Add', welcome: 'All your channels in one place', welcomeText: 'Add the playlist from your provider: a link, a login or a file.',
    paste: 'Paste from clipboard', pasteEmpty: 'The clipboard has no text. Copy the link from your provider’s message.', tabLink: 'Link', tabLogin: 'Login', tabFile: 'File',
    linkLabel: 'Playlist link', linkPlace: 'You can paste the whole message from your provider', server: 'Server address', user: 'Username', pass: 'Password', showPass: 'Show password', hidePass: 'Hide password',
    extra: 'Name and TV guide', plName: 'Playlist name', plNamePlace: 'For example, Home', epg: 'TV guide link', epgPlace: 'Usually not needed',
    gotLink: 'Found a link: {h}', gotLogin: 'Found a login for {h}', gotText: 'This is the playlist itself, all of it will be added', noLink: 'There is no link in this text', filled: 'Filled in from your message. Check it and add.',
    needLink: 'Paste a playlist link', needLogin: 'Fill in the address, username and password', badServer: 'Check the server address', needFile: 'Choose a playlist file',
    pick: 'Choose a file', pickSub: 'M3U or M3U8, up to 60 MB', pickOther: 'Tap to choose another', tooBig: 'The file is over 60 MB. Choose a smaller one.', loadLong: 'A large playlist can take up to a minute',
    order: 'Channel order', clearField: 'Clear the field', ready: 'Playlist opened: {n}', sound: 'Sound and picture', neighbours: 'Nearby channels', swipeNext: 'Next', swipePrev: 'Previous',
    offline: 'No internet', shared: 'Link from another app', aboutTitle: 'About', version: 'Version {v}', save: 'Save', nowOn: 'On now', emptySearch: 'Search by name or number',
    E_NET: 'The address could not be opened. Check the internet connection and the link.', E_TOO_BIG: 'The playlist is too large. Ask your provider for a smaller one.', E_BUSY: 'The phone is busy right now. Try again in a minute.',
    E_FORMAT: 'This phone cannot play this format.', E_PLAYER: 'This channel could not be shown.', E_NO_SOURCE: 'This playlist came from a file. Add a new file to update it.'
  };
  M.t = function (k, p) {
    var s = (HB.i18n.lang === 'en' ? EN : RU)[k];
    if (s === undefined) return HB.i18n.t(k, p);
    return p ? s.replace(/\{(\w+)\}/g, function (m, n) { return p[n] === undefined ? '' : String(p[n]); }) : s;
  };
  M.error = function (code, file) { return RU['E_' + code] && !(file && code === 'EMPTY') ? M.t('E_' + code) : HB.i18n.error(code, file); };
  M.streamError = function (code) { return /^(FORMAT|PLAYER)$/.test(code || '') ? M.t('E_' + code) : HB.i18n.streamError(code); };
})();
