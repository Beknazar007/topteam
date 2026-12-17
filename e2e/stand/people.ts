// Выдуманные люди стенда Kazyk · Хифз. Реальных имён учеников и устазов здесь быть не должно.
export const GROUP = { name: 'Стенд Медресе', code: 'STND26' }; // постоянный код — для тестов и видео
export const GROUP2 = { name: 'Другая группа', code: 'OTHR27' };

type Person = { id: string; tg: number; name: string; lang: 'ru' | 'ky'; appOwner?: boolean };
const p = (n: number, tg: number, name: string, extra: Partial<Person> = {}): Person => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  tg,
  name,
  lang: 'ru',
  ...extra,
});

export const PEOPLE = {
  // Группа «Стенд Медресе»
  owner: p(1, 900001, 'Азамат Владелецов', { appOwner: true }), // владелец платформы и группы
  ustaz: p(2, 900002, 'Айгерим Устазова'), // устаз группы
  student: p(3, 900003, 'Бакыт Окуучуев'), // основной ученик: страница 64/65, прочтения, ошибки, фрагменты
  nopage: p(4, 900004, 'Нурлан Жаңыев'), // второй ученик: страница группы, без прочтений (ключ — с тех пор, как страница была у каждого своя)
  // Без группы
  newowner: p(5, 900005, 'Эрмек Ээсиев', { appOwner: true }), // владелец платформы, группы ещё нет (AC-3)
  newbie: p(10, 900010, 'Тимур Новичков'), // только вошёл, не в группе (AC-2, AC-4)
  outsider: p(99, 900099, 'Гость Сбоку'), // посторонний (AC-44)
  // Группа 2 — чтобы проверить, что устаз не видит чужие группы (AC-20)
  owner2: p(21, 900021, 'Сезим Башкаева', { appOwner: true }),
  student2: p(22, 900022, 'Айжан Чужая'), // у группы 2 нет страницы — ученик без назначенной страницы (AC-11, AC-22)
} as const satisfies Record<string, Person>;

export type Role = keyof typeof PEOPLE;
