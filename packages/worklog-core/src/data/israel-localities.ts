import { OFFICIAL_LOCALITIES } from './israel-localities-official.ts';

export interface Locality {
  /** Hebrew name: the canonical stored value (matches existing place/worker city data). */
  value: string;
  /** Russian name. Only the main cities have one: the official list gives none and none is made up. */
  ru: string;
  /** English name (the official transliteration, title-cased). Empty when the official list gives none. */
  en: string;
}

// [Hebrew, Russian, English]. The first entries are the largest cities, in the order the old short list had them.
// These are the main cities and towns, with Russian names. Every other locality of the official list follows them
// (see israel-localities-official.ts); the tests check that each of these is in the official list.
const ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ['ירושלים', 'Иерусалим', 'Jerusalem'],
  ['תל אביב-יפו', 'Тель-Авив', 'Tel Aviv-Yafo'],
  ['חיפה', 'Хайфа', 'Haifa'],
  ['ראשון לציון', 'Ришон-ле-Цион', 'Rishon LeZion'],
  ['פתח תקווה', 'Петах-Тиква', 'Petah Tikva'],
  ['אשדוד', 'Ашдод', 'Ashdod'],
  ['נתניה', 'Нетания', 'Netanya'],
  ['באר שבע', 'Беэр-Шева', 'Beer Sheva'],
  ['בני ברק', 'Бней-Брак', 'Bnei Brak'],
  ['חולון', 'Холон', 'Holon'],
  ['רמת גן', 'Рамат-Ган', 'Ramat Gan'],
  ['רחובות', 'Реховот', 'Rehovot'],
  ['אשקלון', 'Ашкелон', 'Ashkelon'],
  ['בת ים', 'Бат-Ям', 'Bat Yam'],
  ['כפר סבא', 'Кфар-Сава', 'Kfar Saba'],
  ['הרצליה', 'Герцлия', 'Herzliya'],
  ['חדרה', 'Хадера', 'Hadera'],
  ['לוד', 'Лод', 'Lod'],
  ['רמלה', 'Рамла', 'Ramla'],
  ['רעננה', 'Раанана', "Ra'anana"],
  ['אילת', 'Эйлат', 'Eilat'],
  ['עכו', 'Акко', 'Acre (Akko)'],
  ['קריית גת', 'Кирьят-Гат', 'Kiryat Gat'],
  ['עפולה', 'Афула', 'Afula'],
  ['טבריה', 'Тверия', 'Tiberias'],
  ['ראש העין', 'Рош-ха-Аин', "Rosh Ha'ayin"],
  ['ערד', 'Арад', 'Arad'],
  ['מודיעין-מכבים-רעות', 'Модиин-Маккабим-Реут', "Modi'in-Maccabim-Re'ut"],
  ['בית שמש', 'Бейт-Шемеш', 'Beit Shemesh'],
  ['נהריה', 'Нагария', 'Nahariya'],
  ['כרמיאל', 'Кармиэль', 'Karmiel'],
  ['קריית שמונה', 'Кирьят-Шмона', 'Kiryat Shmona'],
  ['קריית אתא', 'Кирьят-Ата', 'Kiryat Ata'],
  ['קריית ביאליק', 'Кирьят-Бялик', 'Kiryat Bialik'],
  ['קריית מוצקין', 'Кирьят-Моцкин', 'Kiryat Motzkin'],
  ['קריית ים', 'Кирьят-Ям', 'Kiryat Yam'],
  ['נס ציונה', 'Нес-Циона', 'Ness Ziona'],
  ['גבעתיים', 'Гиватаим', 'Givatayim'],
  ['אור יהודה', 'Ор-Иегуда', 'Or Yehuda'],
  ['יבנה', 'Явне', 'Yavne'],
  ['אור עקיבא', 'Ор-Акива', 'Or Akiva'],
  ['קריית מלאכי', 'Кирьят-Малахи', 'Kiryat Malakhi'],
  ['אופקים', 'Офаким', 'Ofakim'],
  ['נתיבות', 'Нетивот', 'Netivot'],
  ['שדרות', 'Сдерот', 'Sderot'],
  ['דימונה', 'Димона', 'Dimona'],
  ['ירוחם', 'Ерухам', 'Yeruham'],
  ['מצפה רמון', 'Мицпе-Рамон', 'Mitzpe Ramon'],
  ['נצרת', 'Назарет', 'Nazareth'],
  ['נוף הגליל', 'Ноф-ха-Галиль', 'Nof HaGalil'],
  ['מגדל העמק', 'Мигдаль-ха-Эмек', 'Migdal HaEmek'],
  ['יקנעם עילית', 'Йокнеам-Илит', 'Yokneam Illit'],
  ['זכרון יעקב', 'Зихрон-Яаков', "Zikhron Ya'akov"],
  ['פרדס חנה-כרכור', 'Пардес-Хана-Каркур', 'Pardes Hanna-Karkur'],
  ['קריית טבעון', 'Кирьят-Тивон', 'Kiryat Tivon'],
  ['נשר', 'Нешер', 'Nesher'],
  ['טירת כרמל', 'Тират-Кармель', 'Tirat Carmel'],
  ['עתלית', 'Атлит', 'Atlit'],
  ['דאלית אל-כרמל', 'Далият-эль-Кармель', 'Daliyat al-Karmel'],
  ['באקה אל-גרבייה', 'Бака-эль-Гарбия', 'Baqa al-Gharbiyye'],
  ['אום אל-פחם', 'Умм-эль-Фахм', 'Umm al-Fahm'],
  ['טייבה', 'Тайбе', 'Tayibe'],
  ['טירה', 'Тира', 'Tira'],
  ['קלנסווה', 'Калансуэ', 'Qalansawe'],
  ['כפר קאסם', 'Кфар-Касем', 'Kafr Qasim'],
  ['רהט', 'Рахат', 'Rahat'],
  ['תל שבע', 'Тель-Шева', 'Tel Sheva'],
  ['אלעד', 'Эльад', 'Elad'],
  ['מודיעין עילית', 'Модиин-Илит', "Modi'in Illit"],
  ['ביתר עילית', 'Бейтар-Илит', 'Beitar Illit'],
  ['בית שאן', 'Бейт-Шеан', "Beit She'an"],
  ['שפרעם', 'Шфарам', "Shfar'am"],
  ['סח׳נין', 'Сахнин', 'Sakhnin'],
  ['כפר יונה', 'Кфар-Йона', 'Kfar Yona'],
  ['קדימה-צורן', 'Кдима-Цоран', 'Kadima-Zoran'],
  ['אבן יהודה', 'Эвен-Иегуда', 'Even Yehuda'],
  ['תל מונד', 'Тель-Монд', 'Tel Mond'],
  ['הוד השרון', 'Ход-ха-Шарон', 'Hod HaSharon'],
  ['רמת השרון', 'Рамат-ха-Шарон', 'Ramat HaSharon'],
  ['גני תקווה', 'Ганей-Тиква', 'Ganei Tikva'],
  ['קריית אונו', 'Кирьят-Оно', 'Kiryat Ono'],
  ['יהוד-מונוסון', 'Иегуд-Моносон', 'Yehud-Monosson'],
  ['שוהם', 'Шохам', 'Shoham'],
  ['גדרה', 'Гедера', 'Gedera'],
  ['גן יבנה', 'Ган-Явне', 'Gan Yavne'],
  ['קריית עקרון', 'Кирьят-Экрон', 'Kiryat Ekron'],
  ['מזכרת בתיה', 'Мазкерет-Батья', 'Mazkeret Batya'],
  ['באר יעקב', 'Беэр-Яаков', "Be'er Ya'akov"],
  ['בנימינה-גבעת עדה', 'Биньямина-Гиват-Ада', "Binyamina-Giv'at Ada"],
  ['חריש', 'Хариш', 'Harish'],
  ['אריאל', 'Ариэль', 'Ariel'],
  ['מעלה אדומים', 'Маале-Адумим', "Ma'ale Adumim"],
  ['גבעת זאב', 'Гиват-Зеэв', "Giv'at Ze'ev"],
  ['מבשרת ציון', 'Мевасерет-Цион', 'Mevaseret Zion'],
  ['צפת', 'Цфат', 'Safed (Tzfat)'],
  ['חצור הגלילית', 'Хацор-ха-Глилит', 'Hazor HaGlilit'],
  ['קצרין', 'Кацрин', 'Katzrin'],
  ['מעלות-תרשיחא', 'Маалот-Таршиха', 'Ma\'alot-Tarshiha'],
  ['שלומי', 'Шломи', 'Shlomi'],
  ['ראש פינה', 'Рош-Пина', 'Rosh Pina'],
  ['טמרה', 'Тамра', 'Tamra'],
  ['גבעת שמואל', 'Гиват-Шмуэль', "Giv'at Shmuel"],
  ['אזור', 'Азор', 'Azor'],
  ['סביון', 'Савьон', 'Savyon'],
  ['עומר', 'Омер', 'Omer'],
  ['להבים', 'Лехавим', 'Lehavim'],
  ['מיתר', 'Митар', 'Meitar'],
];

/**
 * What two spellings of the same locality share: quotes dropped, spaces and hyphens read alike, and a doubled yod
 * read as one (קריית גת and קרית גת are the same place). Used to avoid listing a locality twice.
 */
export function localityKey(he: string): string {
  return he
    .replace(/["'׳״`’]/g, '')
    .split(/[\s\-–]+/)
    .filter(Boolean)
    .map((w) => w.replace(/יי/g, 'י'))
    .join(' ');
}

/** "QIRYAT MAL'AKHI" → "Qiryat Mal'akhi". */
function titleCase(en: string): string {
  return en.toLowerCase().replace(/(^|[\s\-.(])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

const curated: Locality[] = ROWS.map(([he, ru, en]) => ({ value: he, ru, en }));

// The rest of the official list, in its own alphabetical order, skipping what the main list already has.
const known = new Set(ROWS.map(([he]) => localityKey(he)));
const others: Locality[] = [];
for (const [he, official] of OFFICIAL_LOCALITIES) {
  const key = localityKey(he);
  if (known.has(key)) continue;
  known.add(key);
  const en = official ? titleCase(official) : '';
  others.push({ value: he, ru: '', en });
}

export const CITIES: readonly Locality[] = [...curated, ...others];

export type CityLang = 'he' | 'ru' | 'en';
export interface CityOption {
  /** What is stored: the Hebrew name. */
  value: string;
  /** The name in the user's language. */
  label: string;
  /** The other names, so a city is found by typing it in any language. */
  search: string;
}

/**
 * A city's name in the user's language: Hebrew for Hebrew, Russian for Russian, English for English. Where a
 * language has no name for a city (Russian names exist for the main cities only) the English one is shown, then the Hebrew.
 */
export function cityName(c: Locality, lang: CityLang): string {
  if (lang === 'he') return c.value;
  if (lang === 'ru') return c.ru || c.en || c.value;
  return c.en || c.value;
}

/**
 * The options of a city picker, each named in the user's language. Two cities that would read the same get their
 * Hebrew name added so they can be told apart. Typing finds a city in any of its languages.
 */
export function cityOptions(lang: CityLang): CityOption[] {
  const names = CITIES.map((c) => cityName(c, lang));
  const seen = new Map<string, number>();
  for (const n of names) seen.set(n, (seen.get(n) ?? 0) + 1);
  return CITIES.map((c, i) => ({
    value: c.value,
    label: (seen.get(names[i]) ?? 0) > 1 ? `${names[i]} — ${c.value}` : names[i],
    search: [c.ru, c.en].filter(Boolean).join(' '),
  }));
}

const cityByKey = new Map(CITIES.map((c) => [localityKey(c.value), c.value]));

/**
 * The stored spelling of a city: the same name written another way (קרית גת for קריית גת, with or without a quote
 * or a hyphen) gives the listed one. null when it is not a known locality.
 */
export function canonicalCity(value: string): string | null {
  return cityByKey.get(localityKey(value.trim())) ?? null;
}
