// Браузерные мини-игры витрины /go/. Данные статические: карточки
// собираются на сервере, а жанры работают как фильтр в нижней панели.

export interface BrowserGame {
  slug: string;
  title: string;
  desc: string;
  emoji: string;
  href: string;
  genres: string[];
  colors: [string, string];
  badge?: string;
  poster?: string;
}

export const BROWSER_GAMES_UPDATED = '2026-12-06';

export const BROWSER_GAMES: BrowserGame[] = [
  {
    slug: 'utki',
    title: 'Утки',
    desc: 'Пали по уткам и не дай им обкакать пушку: очки, уровни и растущая сложность.',
    emoji: '🦆',
    href: '/go/games/utki/',
    genres: ['аркада', 'шутер'],
    colors: ['#f7b733', '#fc4a1a'],
    poster: '/go/games/utki/poster-800.webp',
  },
  {
    slug: 'fishing',
    title: 'Рыбалка',
    desc: 'Забрось удочку, следи за едой и водой, готовь улов и набивай инвентарь.',
    emoji: '🎣',
    href: '/go/games/fishing/',
    genres: ['симулятор', 'рыбалка'],
    colors: ['#38bdf8', '#0ea5e9'],
    poster: '/go/games/fishing/poster-800.webp',
  },
  {
    slug: 'slon',
    title: 'Слон',
    desc: 'Аркадный 3D-шутер: беги, стреляй и выживай в неизвестной реальности.',
    emoji: '🐘',
    href: '/go/games/slon/',
    genres: ['шутер', '3d'],
    colors: ['#a78bfa', '#6ec1ff'],
    badge: 'NEW',
  },
];

export const BROWSER_GAME_FILTERS = [
  { key: 'all', label: 'Все' },
  { key: 'аркада', label: 'Аркада' },
  { key: 'шутер', label: 'Шутер' },
  { key: 'симулятор', label: 'Симулятор' },
  { key: 'рыбалка', label: 'Рыбалка' },
  { key: '3d', label: '3D' },
];
