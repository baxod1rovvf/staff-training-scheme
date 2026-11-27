// Everything the tour shows lives in this file: photos, dots, rooms and texts.
// Positions (x, y) are fractions of the photo: 0 = left/top edge, 1 = right/bottom edge.

window.TOUR = {
  // One entry per photo ("spot"). `title` is shown at the bottom of the screen.
  scenes: {
    street:   { photo: 'photos/street.jpg',  title: 'street' },
    doors:    { photo: 'photos/doors.jpg',   title: 'doors' },
    'door-r': { photo: 'photos/door-r.jpg',  title: 'doorRight' },
    'hall-1': { photo: 'photos/hall-1.jpg',  title: 'corridor' },
    'hall-2': { photo: 'photos/hall-2.jpg',  title: 'atStairs' },
    landing:  { photo: 'photos/landing.jpg', title: 'landing' },
    stairs:   { photo: 'photos/stairs.jpg',  title: 'stairs' },
    hub:      { photo: 'photos/hub.jpg',     title: 'hub' },
    centre:   { photo: 'photos/centre.jpg',  title: 'centre' },
    small:    { photo: 'photos/small.jpg',   title: 'small' }
  },

  // The walk from the street to the main area, one entry per door.
  // `null` = photos not added yet (the dot shows "coming soon").
  doors: {
    right: ['street', 'doors', 'door-r', 'hall-1', 'hall-2', 'landing', 'stairs', 'hub'],
    left: null
  },

  // How one photo turns into the next.
  // zoom: [x, y, size] = where the next photo sits inside this one (as a square of the same shape).
  // turn: the view slides sideways, like turning a corner.
  moves: {
    'street>doors':   { zoom: [0.230, 0.249, 0.523] },
    'doors>door-r':   { zoom: [0.451, 0.159, 0.442] },
    'door-r>hall-1':  { zoom: [0.370, 0.410, 0.250] },
    'hall-1>hall-2':  { zoom: [0.280, 0.180, 0.500] },
    'hall-2>landing': { zoom: [0.300, 0.270, 0.330] },
    'landing>stairs': { turn: 'right' },
    'stairs>hub':     { zoom: [0.360, 0.020, 0.300] }
    // Moves made by clicking a dot (main area -> centre, etc.) zoom toward that dot.
  },

  // Dots on each photo.
  //  door: picks an entrance; go: walks to another spot; room: opens the room's card.
  dots: {
    street: [
      { kind: 'door', door: 'left',  x: 0.413, y: 0.330, label: 'doorLeft' },
      { kind: 'door', door: 'right', x: 0.585, y: 0.355, label: 'doorRight' }
    ],
    doors: [
      { kind: 'door', door: 'left',  x: 0.350, y: 0.175, label: 'doorLeft' },
      { kind: 'door', door: 'right', x: 0.675, y: 0.235, label: 'doorRight' }
    ],
    hub: [
      { kind: 'go', to: 'small',  x: 0.645, y: 0.500, label: 'small' },
      { kind: 'go', to: 'centre', x: 0.820, y: 0.610, label: 'centre' }
    ],
    centre: [
      { kind: 'room', room: 'london',  x: 0.190, y: 0.460 },
      { kind: 'room', room: 'newyork', x: 0.740, y: 0.460 }
    ],
    small: [
      { kind: 'room', room: 'chicago', x: 0.430, y: 0.400 },
      { kind: 'room', room: 'room4',   x: 0.565, y: 0.430 }
    ]
  },

  // Rooms. Leave a field out (or empty) and it is not shown.
  // A room with no details shows "details coming soon".
  rooms: {
    london: {
      name: { uz: 'London', ru: 'Лондон', en: 'London' },
      size: 9,          // m²
      students: 30,
      teachers: [{ name: { uz: 'Gulrux', ru: 'Гулрух', en: 'Gulrux' }, subjects: ['intensive', 'general'] }],
      amenities: ['fan', 'heater', 'tv', 'bin']
    },
    newyork: {
      name: { uz: 'New York', ru: 'Нью-Йорк', en: 'New York' },
      size: 15,
      students: 60,
      teachers: [{ name: { uz: 'Jasurbek', ru: 'Жасурбек', en: 'Jasurbek' }, subjects: ['intensive'] }],
      amenities: ['fan', 'heater', 'tv', 'curtains']
    },
    chicago: {
      name: { uz: 'Chicago', ru: 'Чикаго', en: 'Chicago' }
    },
    room4: {
      name: null // name not confirmed yet: shown as "Room"
    }
  },

  // Words used in room cards.
  subjects: {
    intensive: { uz: 'Intensiv', ru: 'Интенсив', en: 'Intensive' },
    general:   { uz: 'Umumiy ingliz tili', ru: 'Общий английский', en: 'General English' }
  },
  amenities: {
    fan:      { icon: 'fan',     uz: 'Ventilyator',  ru: 'Вентилятор',    en: 'Fan' },
    heater:   { icon: 'flame',   uz: 'Isitgich',     ru: 'Обогреватель',  en: 'Heater' },
    tv:       { icon: 'tv',      uz: 'Televizor',    ru: 'Телевизор',     en: 'TV' },
    curtains: { icon: 'blinds',  uz: 'Pardalar',     ru: 'Шторы',         en: 'Curtains' },
    bin:      { icon: 'trash',   uz: 'Axlat qutisi', ru: 'Мусорная корзина', en: 'Waste bin' }
  },

  // Interface texts in three languages.
  text: {
    uz: {
      welcome: '<b>EDUNEST</b>ga<br>xush kelibsiz',
      tagline: 'Orzular Edunestdan boshlanadi',
      scrollCue: 'Ichkariga kirish uchun pastga suring',
      chooseDoor: 'Eshiklardan birini tanlang',
      keepScrolling: 'Davom etish uchun pastga suring',
      whereTo: 'Qayerga borasiz? Nuqtani bosing',
      pickRoom: 'Xona haqida bilish uchun nuqtani bosing',
      back: 'Orqaga',
      skip: 'Xonalarga oʻtish',
      doorSoon: 'Bu eshik tez orada qoʻshiladi',
      street: 'Edunest', doors: 'Ikki kirish', doorLeft: 'Chap eshik', doorRight: 'Oʻng eshik',
      corridor: 'Yoʻlak', atStairs: 'Zinapoya oldida', landing: 'Zinapoya maydonchasi',
      stairs: 'Ikkinchi qavatga', hub: 'Asosiy zal', centre: 'Markaz', small: 'Kichik yoʻlak',
      room: 'Xona', size: 'Maydoni', capacity: 'Sigʻimi', students: 'oʻquvchi',
      teachers: 'Oʻqituvchilar', amenities: 'Qulayliklar',
      roomSoon: 'Bu xona haqida maʼlumot tez orada qoʻshiladi',
      close: 'Yopish', progress: 'Yoʻl'
    },
    ru: {
      welcome: 'Добро пожаловать<br>в <b>EDUNEST</b>',
      tagline: 'Мечты начинаются с Edunest',
      scrollCue: 'Листайте вниз, чтобы войти',
      chooseDoor: 'Выберите одну из дверей',
      keepScrolling: 'Листайте дальше',
      whereTo: 'Куда пойдём? Нажмите на точку',
      pickRoom: 'Нажмите на точку, чтобы узнать о кабинете',
      back: 'Назад',
      skip: 'К кабинетам',
      doorSoon: 'Эта дверь скоро появится',
      street: 'Edunest', doors: 'Два входа', doorLeft: 'Левая дверь', doorRight: 'Правая дверь',
      corridor: 'Коридор', atStairs: 'У лестницы', landing: 'Лестничная площадка',
      stairs: 'На второй этаж', hub: 'Главный зал', centre: 'Центр', small: 'Малый коридор',
      room: 'Кабинет', size: 'Площадь', capacity: 'Вместимость', students: 'учеников',
      teachers: 'Преподаватели', amenities: 'Удобства',
      roomSoon: 'Информация об этом кабинете скоро появится',
      close: 'Закрыть', progress: 'Путь'
    },
    en: {
      welcome: 'Welcome to<br><b>EDUNEST</b>',
      tagline: 'Dreams start at Edunest',
      scrollCue: 'Scroll down to step inside',
      chooseDoor: 'Choose one of the doors',
      keepScrolling: 'Keep scrolling',
      whereTo: 'Where to? Tap a dot',
      pickRoom: 'Tap a dot to see the room',
      back: 'Back',
      skip: 'Skip to rooms',
      doorSoon: 'This door is coming soon',
      street: 'Edunest', doors: 'Two entrances', doorLeft: 'Left door', doorRight: 'Right door',
      corridor: 'Corridor', atStairs: 'At the stairs', landing: 'Landing',
      stairs: 'Up to the 2nd floor', hub: 'Main area', centre: 'Centre', small: 'Small passage',
      room: 'Room', size: 'Size', capacity: 'Capacity', students: 'students',
      teachers: 'Teachers', amenities: 'Amenities',
      roomSoon: 'Details for this room are coming soon',
      close: 'Close', progress: 'Progress'
    }
  }
};
