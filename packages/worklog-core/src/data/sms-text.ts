/** SMS text rules with no dependencies — safe to import in browser code (Admin → SMS). */
export type SmsLang = 'ru' | 'he' | 'en';
export const SMS_LANGS: SmsLang[] = ['ru', 'he', 'en'];
export const SMS_DAILY_CAP = 30;
export const SMS_PRICE_USD = 0.2575;

export const DEFAULT_SMS_TEMPLATES: Record<SmsLang, string> = {
  ru: 'Привет, {name}! Рома приглашает тебя в FlowCat — приложение для смен. Открой ссылку: {link}',
  he: 'שלום {name}! רומה מזמין אותך ל-FlowCat — אפליקציית המשמרות. פתח/י את הקישור: {link}',
  en: 'Hi {name}! Roma invites you to FlowCat, the shifts app. Open the link: {link}',
};

const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';

/** How many SMS parts Twilio bills for this text. */
export function smsSegments(text: string): number {
  const chars = [...text];
  let units = 0;
  let gsm = true;
  for (const c of chars) {
    if (GSM.includes(c)) units += 1;
    else if (GSM_EXT.includes(c)) units += 2;
    else { gsm = false; break; }
  }
  if (!gsm) {
    const n = [...text].reduce((s, c) => s + (c.codePointAt(0)! > 0xffff ? 2 : 1), 0); // UTF-16 units
    return n <= 70 ? 1 : Math.ceil(n / 67);
  }
  return units <= 160 ? 1 : Math.ceil(units / 153);
}

export function renderSms(tpl: string, v: { name: string; link: string }): string {
  return tpl.replaceAll('{name}', v.name).replaceAll('{link}', v.link);
}

/** '' when the template can be saved, else the reason in Russian. */
export function checkSmsTemplate(text: string): string {
  const t = (text ?? '').trim();
  if (!t.includes('{link}')) return 'В тексте должна быть ссылка: {link}';
  if (t.length > 500) return 'Слишком длинно: не больше 500 символов';
  return '';
}

