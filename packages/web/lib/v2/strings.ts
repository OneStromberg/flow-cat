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
  soFar: 'This month', inMonth: 'Hours', approvedTo: 'Approved up to {day}', notApproved: 'Not approved yet', comingUp: 'Coming up', worked: 'Worked', noDays: 'No shifts in this month.', noneAhead: 'No shifts planned.',
  confirmed: 'Confirmed', waiting: 'Waiting', approved: 'Approved', noRecord: 'No record', noOut: 'No check-out', onSite: 'On shift now', absent: 'Not worked', typed: 'Typed by you', typedNote: 'Counted in your hours. Your manager can correct it.', typedTwice: 'You also checked in at that time. The same time counts once.', showAll: 'Show all {n}', planned: 'Planned {time}', recordedAs: 'Recorded {time}',
  wrong: 'Hours look wrong?', wrongWhat: 'What should be different?', send: 'Send', sentOk: 'Your manager got the message', sentBefore: 'You wrote about this day a few minutes ago. Call if it is urgent.',
  daysOff: 'Days off', askOff: 'Ask for days off', from: 'From', to: 'To', reason: 'Reason (not required)', offWaiting: 'Waiting for an answer', offYes: 'Approved', offNo: 'Declined', offSent: 'Sent. You will see the answer here.', offDates: 'Check the dates: from today on, and the end not before the start.', offExists: 'You already asked for some of these days.',
  prevMonth: 'Previous month', nextMonth: 'Next month', language: 'Language', details: 'My details', typeHours: 'Type hours by hand (current page)',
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
  soFar: 'Этот месяц', inMonth: 'Часы', approvedTo: 'Подтверждено до {day}', notApproved: 'Ещё не подтверждено', comingUp: 'Впереди', worked: 'Отработано', noDays: 'В этом месяце смен нет.', noneAhead: 'Запланированных смен нет.',
  confirmed: 'Приду', waiting: 'Ожидает', approved: 'Подтверждено', noRecord: 'Нет отметки', noOut: 'Нет отметки ухода', onSite: 'Вы на смене', absent: 'Не работали', typed: 'Внесено вами', typedNote: 'Входит в ваши часы. Менеджер может исправить.', typedTwice: 'На это время уже есть отметка. Одно и то же время считается один раз.', showAll: 'Показать все: {n}', planned: 'План {time}', recordedAs: 'Записано {time}',
  wrong: 'Ошибка в часах?', wrongWhat: 'Что нужно исправить?', send: 'Отправить', sentOk: 'Менеджер получил сообщение', sentBefore: 'Вы уже писали об этом дне несколько минут назад. Если срочно, позвоните.',
  daysOff: 'Выходные', askOff: 'Попросить выходные', from: 'С', to: 'По', reason: 'Причина (необязательно)', offWaiting: 'Ждёт ответа', offYes: 'Одобрено', offNo: 'Отклонено', offSent: 'Отправлено. Ответ появится здесь.', offDates: 'Проверьте даты: не раньше сегодня, конец не раньше начала.', offExists: 'Вы уже просили часть этих дней.',
  prevMonth: 'Предыдущий месяц', nextMonth: 'Следующий месяц', language: 'Язык', details: 'Мои данные', typeHours: 'Внести часы вручную (текущая страница)',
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
  soFar: 'החודש', inMonth: 'שעות', approvedTo: 'אושר עד {day}', notApproved: 'עדיין לא אושר', comingUp: 'בקרוב', worked: 'עבדת', noDays: 'אין משמרות בחודש הזה.', noneAhead: 'אין משמרות מתוכננות.',
  confirmed: 'אגיע', waiting: 'ממתין', approved: 'אושר', noRecord: 'אין רישום', noOut: 'אין רישום יציאה', onSite: 'במשמרת עכשיו', absent: 'לא עבדת', typed: 'הוזן על ידך', typedNote: 'נכלל בשעות שלך. המנהל יכול לתקן.', typedTwice: 'כבר יש רישום לזמן הזה. אותו זמן נספר פעם אחת.', showAll: 'הצגת כל המשמרות: {n}', planned: 'מתוכנן {time}', recordedAs: 'נרשם {time}',
  wrong: 'טעות בשעות?', wrongWhat: 'מה צריך לתקן?', send: 'שליחה', sentOk: 'המנהל קיבל את ההודעה', sentBefore: 'כתבת על היום הזה לפני כמה דקות. אם דחוף, יש להתקשר.',
  daysOff: 'ימי חופש', askOff: 'בקשת ימי חופש', from: 'מתאריך', to: 'עד תאריך', reason: 'סיבה (לא חובה)', offWaiting: 'ממתין לתשובה', offYes: 'אושר', offNo: 'לא אושר', offSent: 'נשלח. התשובה תופיע כאן.', offDates: 'יש לבדוק את התאריכים: מהיום והלאה, והסיום לא לפני ההתחלה.', offExists: 'כבר ביקשת חלק מהימים האלה.',
  prevMonth: 'החודש הקודם', nextMonth: 'החודש הבא', language: 'שפה', details: 'הפרטים שלי', typeHours: 'הזנת שעות ידנית (הדף הנוכחי)',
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
