import { type Lang } from '../i18n/strings';

/** Guard texts that only the new design has. Everything else comes from lib/i18n/strings.ts. New RU/HE lines still need a native reader. */
const EN = {
  shift: 'Shift', days: 'My days', me: 'Me', manager: 'Manager',
  startsIn: 'Starts in', beThere: 'Be there by {time}', started: 'Shift started', ago: '{x} ago',
  tooFar: 'Too far to start', away: '{d} away', fromSite: '{d} from the site', notThere: 'You are not at the site yet',
  madeIt: 'You made it', ready: 'Ready to start', atSite: 'You are at the site',
  start: 'Start shift', end: 'End shift', whatNow: 'What can I do?', walk: 'Walk to the site. The start button appears when you arrive.',
  checkPlace: 'Check my location', checkAgain: 'Check my location again', checking: 'Checking your location…', needPlace: 'Allow location so the shift can start',
  onShift: 'On shift', left: '{x} left', since: 'Started {s}', sincePaid: 'Started {s}. Paid from {p}', timeUp: 'Shift ended at {e}', canFinish: 'You can finish now',
  done: 'Shift finished', recorded: '{x} recorded', off: 'No shift today', nextOne: 'Next: {day}, {time}',
  over: 'Shift is over', cancelled: 'Shift cancelled',
  directions: 'Directions', openDirections: 'Open directions', imLate: 'I’m late', howLate: 'How late will you be?', hourOrMore: 'An hour or more', lateSent: 'Your message was sent', lateRepeat: 'Not sent: you wrote a few minutes ago. Call to give the new time.',
  coming: 'I’m coming', cant: 'I can’t', contactHere: 'Contact for this site', takePhoto: 'Take photo', alsoToday: 'Also today', close: 'Close', loadFail: 'The page could not load. Check the connection.',
  soon: 'Not redesigned yet', soonHow: 'Use the current page for now. It opens in a new tab.', openCurrent: 'Open the current page',
  h: 'h', m: 'min', meters: 'm', km: 'km',
};
type Texts = typeof EN;

const RU: Texts = {
  shift: 'Смена', days: 'Мои дни', me: 'Профиль', manager: 'Менеджер',
  startsIn: 'До начала', beThere: 'Будьте на месте к {time}', started: 'Смена началась', ago: '{x} назад',
  tooFar: 'Слишком далеко', away: '{d} до объекта', fromSite: '{d} до объекта', notThere: 'Вы ещё не на объекте',
  madeIt: 'Вы пришли', ready: 'Можно начинать', atSite: 'Вы на объекте',
  start: 'Начать смену', end: 'Завершить смену', whatNow: 'Что делать?', walk: 'Подойдите к объекту. Кнопка появится, когда вы будете на месте.',
  checkPlace: 'Проверить, где я', checkAgain: 'Проверить место ещё раз', checking: 'Определяем место…', needPlace: 'Разрешите геопозицию, чтобы начать смену',
  onShift: 'Вы на смене', left: 'Ещё {x}', since: 'Начало {s}', sincePaid: 'Начало {s}. Часы идут с {p}', timeUp: 'Смена закончилась в {e}', canFinish: 'Можно завершать',
  done: 'Смена завершена', recorded: 'Записано {x}', off: 'Сегодня смены нет', nextOne: 'Следующая: {day}, {time}',
  over: 'Смена уже прошла', cancelled: 'Смена отменена',
  directions: 'Маршрут', openDirections: 'Открыть маршрут', imLate: 'Опаздываю', howLate: 'На сколько вы опоздаете?', hourOrMore: 'Час или больше', lateSent: 'Сообщение отправлено', lateRepeat: 'Не отправлено: вы уже писали несколько минут назад. Позвоните и сообщите новое время.',
  coming: 'Приду', cant: 'Не смогу', contactHere: 'Контакт объекта', takePhoto: 'Сделать фото', alsoToday: 'Ещё сегодня', close: 'Закрыть', loadFail: 'Страница не загрузилась. Проверьте связь.',
  soon: 'Новой версии пока нет', soonHow: 'Пока пользуйтесь текущей страницей. Она откроется в новой вкладке.', openCurrent: 'Открыть текущую страницу',
  h: 'ч', m: 'мин', meters: 'м', km: 'км',
};

const HE: Texts = {
  shift: 'משמרת', days: 'הימים שלי', me: 'פרופיל', manager: 'ניהול',
  startsIn: 'מתחילים בעוד', beThere: 'יש להגיע עד {time}', started: 'המשמרת התחילה', ago: 'לפני {x}',
  tooFar: 'רחוק מדי', away: '{d} מהאתר', fromSite: '{d} מהאתר', notThere: 'עדיין לא באתר',
  madeIt: 'הגעת', ready: 'אפשר להתחיל', atSite: 'את/ה באתר',
  start: 'התחל משמרת', end: 'סיים משמרת', whatNow: 'מה אפשר לעשות?', walk: 'יש להתקרב לאתר. הכפתור יופיע בהגעה.',
  checkPlace: 'לבדוק את המיקום שלי', checkAgain: 'לבדוק מיקום שוב', checking: 'בודקים מיקום…', needPlace: 'יש לאשר מיקום כדי להתחיל משמרת',
  onShift: 'במשמרת', left: 'נשארו {x}', since: 'התחלה {s}', sincePaid: 'התחלה {s}. השעות נספרות מ-{p}', timeUp: 'המשמרת הסתיימה ב-{e}', canFinish: 'אפשר לסיים',
  done: 'המשמרת הסתיימה', recorded: 'נרשמו {x}', off: 'אין לך משמרת היום', nextOne: 'הבאה: {day}, {time}',
  over: 'המשמרת כבר עברה', cancelled: 'המשמרת בוטלה',
  directions: 'ניווט', openDirections: 'פתיחת ניווט', imLate: 'אני מאחר/ת', howLate: 'בכמה זמן תאחר/י?', hourOrMore: 'שעה או יותר', lateSent: 'ההודעה נשלחה', lateRepeat: 'לא נשלח: כבר שלחת הודעה לפני כמה דקות. יש להתקשר ולעדכן את השעה החדשה.',
  coming: 'אגיע', cant: 'לא אוכל', contactHere: 'איש קשר באתר', takePhoto: 'לצלם', alsoToday: 'עוד היום', close: 'סגירה', loadFail: 'הדף לא נטען. יש לבדוק את החיבור.',
  soon: 'עדיין אין עיצוב חדש', soonHow: 'בינתיים אפשר להשתמש בדף הנוכחי. הוא ייפתח בלשונית חדשה.', openCurrent: 'פתיחת הדף הנוכחי',
  h: 'שע׳', m: 'דק׳', meters: 'מ׳', km: 'ק״מ',
};

const DICT: Record<Lang, Texts> = { en: EN, ru: RU, he: HE };
export type V2Key = keyof Texts;

export function g(key: V2Key, lang: Lang, params: Record<string, string> = {}): string {
  return DICT[lang][key].replace(/\{(\w+)\}/g, (_, name) => params[name] ?? '');
}

/** 276 → "4 h 36 min". Non-breaking inside, so a number never parts from its unit. */
export function fmtMins(mins: number, lang: Lang): string {
  const total = Math.max(0, Math.round(mins));
  const h = Math.floor(total / 60), m = total % 60;
  return [h && `${h}\u00a0${g('h', lang)}`, (m || !h) && `${m}\u00a0${g('m', lang)}`].filter(Boolean).join(' ');
}

/** 243 → "240 m", 1187 → "1.2 km" */
export function fmtMeters(meters: number, lang: Lang): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)}\u00a0${g('meters', lang)}`;
  const km = (meters / 1000).toFixed(meters < 10_000 ? 1 : 0);
  return `${lang === 'ru' ? km.replace('.', ',') : km}\u00a0${g('km', lang)}`;
}

/** The shared texts carry emoji (✅ ❌ 📍 ✓); the new design uses its own icons. */
export const plain = (s: string): string => s.replace(/[\p{Extended_Pictographic}\uFE0F✓]/gu, '').trim();

/** Keeps a name or a time range in its own direction inside Hebrew text. */
export const isolate = (s: string): string => `\u2068${s}\u2069`;
export const ltr = (s: string): string => `\u2066${s}\u2069`;
