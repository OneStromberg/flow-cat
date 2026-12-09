import type { Metadata } from 'next';
import { LargeUi } from '../components/large-ui';

export const metadata: Metadata = { title: 'FlowCat — как зарегистрироваться' };

/** Public step-by-step registration guide for workers (screenshots in /public/help, taken on demo data). */
type Step = { title: string; text: React.ReactNode; img?: string[] };

const STEPS: Step[] = [
  {
    title: 'Откройте ссылку из сообщения',
    text: <>Менеджер отправит вам сообщение с приглашением в FlowCat — по SMS или в WhatsApp. Нажмите на ссылку в сообщении — откроется страница регистрации.</>,
  },
  {
    title: 'Введите теудат зеут два раза',
    text: <>Номер теудат зеут (или паспорта) будет вашим паролем. Введите его в первое поле, потом ещё раз во второе — для проверки. Нажмите <b>«Дальше»</b>.</>,
    img: ['1-password.jpg'],
  },
  {
    title: 'Установите приложение на телефон',
    text: (
      <>
        <p><b>Android:</b> нажмите кнопку <b>«Установить»</b> и подтвердите. Если кнопки нет — откройте меню браузера <b>⋮</b> и выберите <b>«Установить приложение»</b> или <b>«Добавить на главный экран»</b>.</p>
        <p className="mt-3"><b>iPhone:</b> откройте ссылку в <b>Safari</b>, нажмите кнопку <b>«Поделиться»</b> ⬆️, выберите <b>«На экран „Домой“»</b> и нажмите <b>«Добавить»</b>.</p>
        <p className="mt-3">Ссылка открылась внутри WhatsApp или другого приложения? Скопируйте её и откройте в Chrome (Android) или Safari (iPhone).</p>
      </>
    ),
    img: ['2-install.jpg'],
  },
  {
    title: 'Откройте FlowCat с экрана телефона и войдите',
    text: <>На главном экране появится значок FlowCat — нажмите на него. Введите свой <b>номер телефона</b> и <b>теудат зеут</b>, затем нажмите <b>«Войти»</b>.</>,
    img: ['3-login.jpg'],
  },
  {
    title: 'Шаг 1 из 2: ответьте на несколько вопросов',
    text: <>Проверьте имя и фамилию, выберите город, где живёте, транспорт и другие ответы — так менеджер сможет предлагать вам подходящие смены. Нажмите <b>«Дальше»</b>.</>,
    img: ['4-profile.jpg', '5-profile-more.jpg'],
  },
  {
    title: 'Шаг 2 из 2: включите уведомления',
    text: (
      <>
        <p>Чтобы вовремя узнавать о сменах, нажмите <b>«Подключить Telegram»</b> и в Telegram нажмите <b>«Start»</b>. Или нажмите <b>«Включить уведомления»</b> и разрешите их.</p>
        <p className="mt-3">Нет Telegram? Нажмите <b>«У меня нет Telegram»</b>, потом <b>«Готово»</b>. Это нормально.</p>
      </>
    ),
    img: ['6-notify.jpg', '7-finish.jpg'],
  },
  {
    title: 'Готово!',
    text: <>Откроется экран <b>«Смена»</b>. Здесь вы будете отмечать приход и уход на работу. Внизу: <b>«Часы»</b> — ваши отработанные часы, <b>«Профиль»</b> — ваши данные.</>,
    img: ['8-done.jpg'],
  },
];

export default function HelpPage() {
  return (
    <main className="mx-auto max-w-xl p-5">
      <LargeUi />
      <h1 className="text-2xl font-bold">Как зарегистрироваться в FlowCat</h1>
      <p className="mt-2 text-lg text-gray-700">Это займёт около 3 минут. Делайте шаги по порядку.</p>

      <ol className="mt-6 space-y-10">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <h2 className="flex items-start gap-3 text-xl font-bold">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-lg text-white">{i + 1}</span>
              <span className="pt-0.5">{s.title}</span>
            </h2>
            <div className="mt-3 text-lg text-gray-800">{s.text}</div>
            {s.img && (
              <div className="mt-4 flex gap-3 overflow-x-auto">
                {s.img.map((src) => (
                  <img key={src} src={`/help/${src}`} alt={s.title} width={447} height={974} loading="lazy"
                    className="w-60 shrink-0 rounded-2xl border border-gray-200 shadow-sm" />
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>

      <section className="mt-12 rounded-2xl bg-amber-50 p-5 text-lg">
        <h2 className="text-xl font-bold">Что-то не получается?</h2>
        <p className="mt-2">На каждом шаге внизу есть кнопки <b>«Не получается — сообщить менеджеру»</b> и <b>«📞 Позвонить менеджеру»</b>. Нажмите — менеджер свяжется с вами и поможет.</p>
      </section>
    </main>
  );
}
