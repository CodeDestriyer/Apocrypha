// Card courses sold on their own page (#<view>). Text lives in Supabase
// (`course_content`), not here: this repo is public.
export const ATENCION = {
  id: 'atencion-bajo-control',
  kind: 'course',
  view: 'atencion',
  title: 'Atención Bajo Control',
  short: 'Mini-curso: técnicas concretas para enfocar la atención, organizarte y dejar de posponer.',
  cover: '/Atencion-bajo-control-logo.webp',
  author: 'Varkanis',
  // Planned length: the chapter openers show it as a bar before every chapter is written.
  chapters: 7,
  price: { amount: '3', currency: '$' },
  details: ['Mini-curso en tarjetas', 'Se lee en tu cuenta', 'Acceso permanente'],
};

export const CARD_COURSES = [ATENCION];

// PDF book, page #libro.
export const MENTES = {
  id: 'mentes-bajo-control',
  kind: 'book',
  view: 'libro',
  name: 'Mentes Bajo Control',
  title: 'Manipulación Social Nivel 1',
  short: 'Cómo se manipula a las masas y cómo no caer.',
  logo: '/varkanis-libro-mentes-bajo-control.jpg',
  author: 'Varkanis',
  price: { amount: '5,30', currency: '$' },
  // Shown before the buy button: what the money actually gets you.
  details: ['45 páginas', 'PDF, se lee en tu cuenta', 'Acceso permanente'],
};
