import type { CardType } from './model'

const PATHS = {
  back: 'M15 18l-6-6 6-6',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  search: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM16 16l5 5',
  plus: 'M12 5v14M5 12h14',
  mic: 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3',
  send: 'M4 12l16-8-6 16-3-7-7-1z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  reply: 'M9 7l-5 5 5 5M4 12h10a6 6 0 016 6v1',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  pin: 'M9 3h6l-1 6 4 4H6l4-4-1-6zM12 13v8',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z',
  close: 'M6 6l12 12M18 6L6 18',
  down: 'M6 9l6 6 6-6',
  chevron: 'M9 6l6 6-6 6',
  image: 'M4 5h16v14H4zM8.5 11a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM20 15l-5-5-9 9',
  video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  document: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  play: 'M8 5l11 7-11 7V5z',
  pause: 'M8 5v14M16 5v14',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4l2-2zM10 21h4',
  bellOff: 'M6 16V11a6 6 0 018-5.6M18 11v5l2 2H8M10 21h4M4 4l16 16',
  unread: 'M4 6h12M4 6l8 7 4-3.5M4 6v12h16v-7M19 7h.01',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  clock: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6l1-7z',
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5',
  exercise: 'M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10',
  workout: 'M8 4h8v3H8zM8 5H5v16h14V5h-3M9 12h6M9 16h4',
  program: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h3M8 17h6',
  nutrition_plan: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  meal: 'M4 12h16a8 8 0 01-16 0zM9 3v4M13 3v4M3 21h18',
  food: 'M12 8c-4-3-8 0-8 5 0 4 3 8 5 8 1 0 2-1 3-1s2 1 3 1c2 0 5-4 5-8 0-5-4-8-8-5zM12 8c0-3 1-4 3-5',
  booking: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4',
  week: 'M4 20h16M7 20v-6M12 20V8M17 20V4',
  measurement: 'M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4',
  photo: 'M4 8h4l2-3h4l2 3h4v12H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
} satisfies Record<CardType, string> & Record<string, string>

export type IconName = keyof typeof PATHS

export function Icon({ name, className = 'size-5' }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  )
}
