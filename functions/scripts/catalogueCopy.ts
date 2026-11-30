// Renter copy for the catalogue import (scripts/catalogueImport.ts), written by hand from
// each technical sheet — short, friendly English. Keyed by the sorted LOC ids joined
// with "+" (importKeyOf). Prices, deposit, specs and photos come from the sheet / xlsx.
// `whatsIncluded` only when the sheet's RENTAL CONTENT can't be split automatically —
// format "{qty} × {item}" (read by the pick-up checklist, parseIncluded).

export interface ProductCopy {
  name: string;
  shortDesc: string;
  description: string;
  /** 3–4 short occasions ("Game night with friends"). */
  perfectFor: string[];
  /** 3–4 selling points; icon = a Feather name from the admin form preset (FEATURE_ICONS). */
  keyFeatures: { icon: FeatureIcon; text: string }[];
  goodToKnow: string[];
  keywords: string[];
  whatsIncluded?: string[];
}

/** The key-feature icons the admin product form offers (app/admin/product-form.tsx ICON_PRESET). */
export const FEATURE_ICONS = ['zap', 'battery', 'maximize-2', 'feather', 'shield', 'droplet', 'clock', 'users', 'package', 'award', 'book', 'tool'] as const;
export type FeatureIcon = typeof FEATURE_ICONS[number];

const BOARD_GAME_CARE = 'Count every piece before you bring it back — missing pieces are charged.';
const KEEP_DRY = 'Keep it dry and away from food and drinks.';

export const CATALOGUE_COPY: Record<string, ProductCopy> = {
  // ── Tools ─────────────────────────────────────────────────────────────────────
  'LOC-TOO-001': {
    name: 'Bosch tool set, 108 pieces',
    shortDesc: 'A complete toolbox for repairs, assembly and small jobs at home.',
    description: 'Pliers, hammer, saw, wrenches, hex keys, bits, sockets, screws and wall plugs — all in one sturdy case. Perfect for putting up shelves, building furniture or fixing what just broke.',
    perfectFor: ['Moving into a new place', 'Furniture assembly', 'Hanging shelves and pictures', 'Quick home repairs'],
    keyFeatures: [{ icon: 'tool', text: '108 pieces in one case' }, { icon: 'package', text: 'Screws and wall plugs included' }, { icon: 'zap', text: 'Voltage tester and flashlight' }, { icon: 'award', text: 'Bosch quality' }],
    goodToKnow: [
      'Check walls for hidden cables and pipes before drilling or fixing.',
      'The voltage tester is an indicator only — switch the power off before any electrical work.',
      'Put each tool back in its slot: we count them at return.',
    ],
    keywords: ['toolbox', 'tool kit', 'tools', 'bosch', 'hammer', 'screwdriver', 'pliers', 'wrench', 'hex keys', 'sockets', 'diy', 'repair', 'furniture assembly', 'shelves'],
    whatsIncluded: [
      '1 × Protective storage case',
      '1 × Pliers with serrated jaws',
      '1 × Needle-nose pliers',
      '1 × Cutter',
      '1 × Adjustable wrench',
      '1 × Hammer',
      '1 × Saw',
      '1 × Tape measure',
      '1 × Flashlight',
      '1 × Voltage test pen',
      '1 × Electrical tape',
      '8 × Hex keys (1.5 to 6 mm)',
      '11 × Screwdriver bits 25 mm',
      '7 × Precision bits 4 × 28 mm',
      '3 × Drill bits (5, 6, 8 mm)',
      '30 × Screws',
      '30 × Wall plugs',
      '6 × Hex sockets (5 to 10 mm)',
      '1 × Ratchet handle',
      '1 × Socket adapter',
      '1 × Precision bit handle with adapter',
    ],
  },
  'LOC-TOO-002': {
    name: 'Makita cordless hammer drill 18V',
    shortDesc: 'Drill, screw and hammer-drill into wood, metal and masonry.',
    description: 'A powerful 18 V cordless drill-driver with two batteries, a charger and a set of bits. Hang pictures, mount a TV, assemble furniture — it handles concrete walls too.',
    perfectFor: ['Mounting a TV or shelves', 'Furniture assembly', 'Drilling into concrete', 'Weekend DIY projects'],
    keyFeatures: [{ icon: 'battery', text: '2 batteries + charger included' }, { icon: 'zap', text: 'Hammer mode for concrete' }, { icon: 'tool', text: 'Drill and screwdriver bits included' }, { icon: 'feather', text: 'Cordless, 1.7 kg' }],
    goodToKnow: [
      'Check walls for hidden cables and pipes before drilling.',
      'Pick the right mode (drill, screw or hammer) and torque before you start.',
      'Remove the battery before changing bits.',
      'Batteries come charged — please bring them back with some charge left.',
    ],
    keywords: ['drill', 'cordless drill', 'hammer drill', 'screwdriver', 'drill driver', 'makita', '18v', 'concrete', 'masonry', 'diy', 'tv mount', 'shelves', 'furniture assembly'],
  },
  'LOC-TOO-010': {
    name: 'Bosch high-pressure washer 140 bar',
    shortDesc: 'Blast dirt off terraces, cars, bikes and garden furniture.',
    description: 'The Bosch AdvancedAquatak 140 delivers up to 140 bar with a built-in detergent tank and an 8 m hose on a reel. Ideal for a big outdoor clean before the rainy season — or after it.',
    perfectFor: ['Cleaning the terrace', 'Washing the car or motorbike', 'Garden furniture spring clean', 'Before or after the rainy season'],
    keyFeatures: [{ icon: 'zap', text: 'Up to 140 bar' }, { icon: 'droplet', text: 'Built-in detergent tank' }, { icon: 'maximize-2', text: '8 m hose on a reel' }, { icon: 'tool', text: '3 nozzles included' }],
    goodToKnow: [
      'Outdoor use only, with a clean cold-water supply.',
      'Unroll the hose fully and keep the unit upright on stable ground.',
      'Unplug and release the pressure before changing nozzles.',
      'Drain the water and roll the hose back without kinks before return.',
    ],
    keywords: ['pressure washer', 'karcher', 'high pressure', 'cleaner', 'jet wash', 'bosch', 'car wash', 'terrace', 'patio', 'driveway', 'outdoor cleaning', 'motorbike'],
  },

  // ── Home ──────────────────────────────────────────────────────────────────────
  'LOC-HOM-001': {
    name: 'Kenwood sandwich maker',
    shortDesc: 'Golden toasted sandwiches and paninis in minutes.',
    description: 'A compact sandwich maker with non-stick plates that toasts two sandwiches at once. Great for lazy breakfasts, quick lunches or feeding hungry guests.',
    perfectFor: ['Lazy breakfasts', 'Quick lunches at home', 'Feeding hungry guests'],
    keyFeatures: [{ icon: 'users', text: '2 sandwiches at once' }, { icon: 'clock', text: 'Ready in minutes' }, { icon: 'shield', text: 'Non-stick plates' }, { icon: 'package', text: 'Compact, stored in its box' }],
    goodToKnow: [
      'Place it on a stable, heat-resistant surface.',
      'Use only plastic or wooden utensils on the plates.',
      'Unplug and let it cool before cleaning — never put it in water.',
    ],
    keywords: ['sandwich maker', 'toastie', 'panini', 'croque monsieur', 'toaster', 'kenwood', 'breakfast', 'kitchen', 'snack'],
  },
  'LOC-HOM-002': {
    name: 'Folding guest bed with topper 90 × 200',
    shortDesc: 'A real single bed for your guest, folded away in seconds.',
    description: 'A sturdy folding bed with a comfortable 90 × 200 cm foam topper and lockable wheels. It sets up in a minute and rolls back into a corner when your guest leaves. Up to 120 kg.',
    perfectFor: ['Guests staying over', 'Family visiting', 'Temporary sleeping spot'],
    keyFeatures: [{ icon: 'maximize-2', text: 'Single bed 90 × 200 cm' }, { icon: 'feather', text: 'Comfortable foam topper' }, { icon: 'package', text: 'Folds away on wheels' }, { icon: 'shield', text: 'Holds up to 120 kg' }],
    goodToKnow: [
      'Lock the wheels on a flat floor before use.',
      'Always use a fitted sheet or mattress protector.',
      'Keep fingers clear of the folding mechanism.',
      'The bed weighs about 28 kg — plan a car to pick it up.',
    ],
    keywords: ['folding bed', 'guest bed', 'extra bed', 'spare bed', 'single bed', 'mattress', 'topper', 'visitors', 'sleepover', 'family visit'],
  },
  'LOC-HOM-005': {
    name: 'Philips NeoPix 244 Full HD projector',
    shortDesc: 'Movie night on an 80-inch screen — just add a white wall.',
    description: 'A compact Full HD projector with Wi-Fi screen mirroring, HDMI, USB and built-in speakers. Perfect for films, football matches, presentations or a garden cinema after dark.',
    perfectFor: ['Movie night at home', 'Watching the big match', 'Garden cinema', 'Presentations and events'],
    keyFeatures: [{ icon: 'maximize-2', text: 'Picture up to 80 inches' }, { icon: 'award', text: 'Full HD 1080p' }, { icon: 'zap', text: 'Wi-Fi screen mirroring + HDMI' }, { icon: 'clock', text: 'Auto-focus, ready in seconds' }],
    goodToKnow: [
      'For indoor use, on a stable surface with the vents clear.',
      'Let it cool down before packing it away.',
      'Sign out of your personal accounts before return.',
    ],
    keywords: ['projector', 'video projector', 'home cinema', 'movie night', 'film', 'screen', 'philips', 'neopix', 'hdmi', 'full hd', 'football', 'presentation', 'outdoor cinema'],
  },
  'LOC-HOM-007': {
    name: 'Electric fondue set for 8',
    shortDesc: 'Cheese, chocolate or bourguignonne — fondue night for up to 8.',
    description: 'A stainless-steel electric fondue set with a non-stick pot, adjustable thermostat and 8 forks. Melt cheese, dip fruit in chocolate or cook meat in hot oil or broth, right at the table.',
    perfectFor: ['Cheese fondue night', 'Chocolate fondue dessert', 'Dinner party with friends'],
    keyFeatures: [{ icon: 'users', text: 'Up to 8 people, 8 forks' }, { icon: 'zap', text: 'Adjustable thermostat' }, { icon: 'shield', text: 'Non-stick removable pot' }, { icon: 'droplet', text: 'Oil, broth, cheese or chocolate' }],
    goodToKnow: [
      'Fill between the minimum and maximum marks only.',
      'Keep the cable out of the way and let the oil cool completely before moving it.',
      'Hand-wash the pot (no dishwasher) and never put the base in water.',
    ],
    keywords: ['fondue', 'fondue set', 'cheese fondue', 'chocolate fondue', 'bourguignonne', 'dinner party', 'raclette', 'table cooking', 'swiss', 'french', 'party'],
  },
  'LOC-HOM-008': {
    name: 'Tefal crêpe party maker for 6',
    shortDesc: 'Everyone cooks their own mini crêpes at the table.',
    description: 'Six mini crêpe pans on one hot plate, with spatulas and a ladle. Sweet or savoury crêpes, pancakes or blinis — a hit for brunches, kids’ parties and dinners with friends.',
    perfectFor: ['Sunday brunch', 'Kids\u2019 birthday party', 'Crêpe night with friends'],
    keyFeatures: [{ icon: 'users', text: 'Up to 6 people' }, { icon: 'package', text: 'Spatulas and ladle included' }, { icon: 'clock', text: 'Heat indicator: pour when red' }, { icon: 'award', text: 'Tefal, made in France' }],
    goodToKnow: [
      'Wait for the Thermo-Spot to turn red before pouring the batter.',
      'Use only the supplied plastic utensils on the plate.',
      'Unplug and let it cool before cleaning — never put the unit in water.',
    ],
    keywords: ['crepe', 'crêpe', 'crepe maker', 'pancake', 'blinis', 'tefal', 'brunch', 'kids party', 'dessert', 'french', 'dinner party'],
  },
  'LOC-HOM-009': {
    name: 'Tefal raclette and grill for 8',
    shortDesc: 'Melted cheese and a table grill — raclette night for up to 8.',
    description: 'A 2-in-1 raclette and grill with 8 individual pans and a non-stick top plate. Melt cheese underneath, grill vegetables or meat on top, and let everyone cook their own plate.',
    perfectFor: ['Raclette night', 'Dinner party with friends', 'Family gathering', 'Table grill evening'],
    keyFeatures: [{ icon: 'users', text: 'Up to 8 people' }, { icon: 'zap', text: 'Raclette and grill in one' }, { icon: 'droplet', text: 'Pans and plate dishwasher safe' }, { icon: 'award', text: 'Tefal, made in France' }],
    goodToKnow: [
      'Use it on a stable, heat-resistant surface with good ventilation.',
      'Use only plastic or wooden utensils on the non-stick surfaces.',
      'The plate and pans go in the dishwasher; the base never goes in water.',
    ],
    keywords: ['raclette', 'grill', 'table grill', 'cheese', 'tefal', 'dinner party', 'fondue', 'bbq', 'french', 'swiss', 'party'],
  },

  // ── Kids ──────────────────────────────────────────────────────────────────────
  'LOC-KID-002': {
    name: 'Glowy child car seat ISOFIX',
    shortDesc: 'A safe forward-facing car seat for trips with young kids.',
    description: 'A forward-facing car seat with ISOFIX and Top Tether, an adjustable harness, a cup holder and washable covers. Ideal for visiting families or a road trip without bringing your own.',
    perfectFor: ['Family visiting with kids', 'Road trip out of Vientiane', 'Airport pick-up'],
    keyFeatures: [{ icon: 'shield', text: 'ISOFIX + Top Tether' }, { icon: 'users', text: 'Forward-facing, adjustable harness' }, { icon: 'droplet', text: 'Washable covers' }, { icon: 'package', text: 'Cup holder included' }],
    goodToKnow: [
      'Install it following the manufacturer instructions (ISOFIX + Top Tether, or the seatbelt).',
      'Forward-facing only — check the weight and height limits for your child.',
      'Tighten the harness before every trip.',
    ],
    keywords: ['car seat', 'child seat', 'baby seat', 'booster', 'isofix', 'glowy', 'kids', 'toddler', 'road trip', 'travel', 'family visit'],
  },
  'LOC-KID-001+LOC-KID-004+LOC-KID-005': {
    name: 'Travel baby bed set — Chicco cot, mattress and sheet',
    shortDesc: 'Everything for baby to sleep well: cot, mattress and fitted sheet.',
    description: 'A Chicco Goodnight travel cot with breathable mesh sides, a made-to-measure 120 × 60 cm mattress and a cotton fitted sheet. Perfect when family visits with a little one, from birth to 4 years.',
    perfectFor: ['Grandparents visiting with baby', 'Holidays in Vientiane', 'Baby\u2019s nap at a friend\u2019s'],
    keyFeatures: [{ icon: 'package', text: 'Cot, mattress and sheet' }, { icon: 'shield', text: 'Double-safety locks' }, { icon: 'feather', text: 'Breathable mesh sides' }, { icon: 'users', text: 'From birth to 4 years' }],
    goodToKnow: [
      'Set it up on a flat floor, away from windows, cords and heaters.',
      'Check that every lock clicks into place before use.',
      'Use only the supplied mattress with the sheet fitted.',
      'Bring the sheet back washed, or tell us and we’ll clean it.',
    ],
    keywords: ['baby bed', 'travel cot', 'cot', 'crib', 'playard', 'playpen', 'chicco', 'baby', 'infant', 'toddler', 'mattress', 'family visit', 'travel'],
  },

  // ── Outdoor / home sets ───────────────────────────────────────────────────────
  'LOC-HOM-003+LOC-OUT-001+LOC-OUT-002': {
    name: 'Guest sleeping set — air mattress, duvet and pillow',
    shortDesc: 'An extra bed in minutes: queen air mattress, duvet and pillow.',
    description: 'An Intex queen air mattress with a built-in pump, a travel duvet and a travel pillow, each in its bag. Inflates in minutes for guests, sleepovers or a night under the stars.',
    perfectFor: ['Guests staying over', 'Sleepover at home', 'Night under the stars'],
    keyFeatures: [{ icon: 'zap', text: 'Built-in electric pump' }, { icon: 'users', text: 'Queen size, up to 2 adults' }, { icon: 'package', text: 'Duvet and pillow included' }, { icon: 'clock', text: 'Ready in minutes' }],
    goodToKnow: [
      'Inflate on a clean floor free of sharp objects, with the built-in pump only.',
      'Use the duvet and pillow with your own sheets or a pillowcase.',
      'Deflate, fold and pack everything in its bag before return.',
    ],
    keywords: ['air mattress', 'airbed', 'inflatable mattress', 'guest bed', 'extra bed', 'duvet', 'pillow', 'sleeping bag', 'intex', 'sleepover', 'camping', 'family visit'],
  },
  'LOC-OUT-008': {
    name: 'Quechua Arpenaz 4.1 family tent',
    shortDesc: 'A 4-person tent with a dark bedroom and a big living area.',
    description: 'A family tent with one blackout bedroom for 4, a 5 m² living area you can stand in (1.90 m) and Fresh & Black fabric that keeps it cooler and darker. Made for weekends by the river or in the mountains.',
    perfectFor: ['Camping weekend by the river', 'Family trip to Vang Vieng', 'Festival or night out of town'],
    keyFeatures: [{ icon: 'users', text: 'Sleeps 4' }, { icon: 'maximize-2', text: 'Stand-up living area, 1.90 m' }, { icon: 'shield', text: 'Blackout, cooler bedroom' }, { icon: 'package', text: 'Pegs and carry bag included' }],
    goodToKnow: [
      'Pitch it on flat ground cleared of stones and sharp objects.',
      'Secure all pegs and guy lines before anyone sleeps inside.',
      'Dry it completely before packing — and count the pegs.',
      'Packed size 65 × 30 × 25 cm, 11.5 kg.',
    ],
    keywords: ['tent', 'camping tent', 'family tent', '4 person tent', 'quechua', 'arpenaz', 'camping', 'outdoor', 'weekend', 'river', 'vang vieng', 'nam ngum', 'trip'],
  },

  // ── Games ─────────────────────────────────────────────────────────────────────
  'LOC-GAM-011': {
    name: 'Electronic dartboard with cabinet',
    shortDesc: 'Soft-tip darts with automatic scoring and 20 games.',
    description: 'An electronic dartboard in a cabinet with doors, an LCD score display and 20 games, plus 6 soft-tip darts. Hang it on a wall and the evening is sorted.',
    perfectFor: ['Game night with friends', 'Birthday party', 'Rainy afternoon at home'],
    keyFeatures: [{ icon: 'award', text: 'Automatic scoring, 20 games' }, { icon: 'shield', text: 'Soft-tip darts, safer at home' }, { icon: 'package', text: '6 darts + batteries included' }, { icon: 'users', text: 'For all levels' }],
    goodToKnow: [
      'Hang it securely at regulation height (173 cm to the bullseye).',
      'Soft-tip darts only; keep the throwing area clear of people and pets.',
      'Count the 6 darts before return.',
    ],
    keywords: ['darts', 'dartboard', 'electronic darts', 'game', 'pub game', 'party', 'games night', 'decathlon', 'canaveral'],
  },
  'LOC-GAM-055+LOC-GAM-056': {
    name: 'Pétanque family set',
    shortDesc: '8 boules and 4 jacks for a relaxed game outdoors.',
    description: 'A leisure pétanque set with 8 boules, a jack and 3 extra plastic jacks in a carry bag. Play on sand, gravel or grass with family and friends — no experience needed.',
    perfectFor: ['Picnic in the park', 'Garden party', 'Afternoon by the Mekong'],
    keyFeatures: [{ icon: 'users', text: '2 to 4 players, all ages' }, { icon: 'package', text: '8 boules, 4 jacks, carry bag' }, { icon: 'feather', text: 'No experience needed' }],
    goodToKnow: [
      'Play on soft ground and make sure nobody stands in the throwing area.',
      'Wipe the boules and remove sand after play.',
      'Count the 8 boules and 4 jacks before return.',
    ],
    keywords: ['petanque', 'pétanque', 'boules', 'bocce', 'boule', 'outdoor game', 'garden game', 'family game', 'french', 'decathlon', 'park'],
  },
  'LOC-GAM-054': {
    name: 'Catan board game',
    shortDesc: 'Trade, build and settle the island — the modern classic.',
    description: 'Collect resources, trade with your friends and build roads, settlements and cities on the island of Catan. A world-famous strategy game for 3 to 4 players aged 10 and up, about 60 to 90 minutes.',
    perfectFor: ['Game night with friends', 'Family evening', 'Rainy weekend'],
    keyFeatures: [{ icon: 'users', text: '3 to 4 players, 10+' }, { icon: 'clock', text: '60 to 90 minutes' }, { icon: 'award', text: 'World-famous strategy game' }, { icon: 'book', text: 'English edition' }],
    goodToKnow: ['3 to 4 players, 10+, 60 to 90 minutes, English edition.', BOARD_GAME_CARE, KEEP_DRY],
    keywords: ['catan', 'settlers of catan', 'board game', 'strategy game', 'family game', 'games night', 'trading game'],
    whatsIncluded: [
      '19 × Terrain hexes',
      '6 × Sea frame pieces',
      '18 × Number tokens',
      '95 × Resource cards',
      '25 × Development cards',
      '4 × Building cost cards',
      '2 × Special cards (Longest road, Largest army)',
      '60 × Roads (4 colours)',
      '20 × Settlements (4 colours)',
      '16 × Cities (4 colours)',
      '1 × Robber',
      '2 × Dice',
      '1 × Rules and almanac',
      '1 × Original game box',
    ],
  },
  'LOC-GAM-057': {
    name: 'Ticket to Ride board game',
    shortDesc: 'Collect trains and claim railway routes across North America.',
    description: 'An award-winning family strategy game: collect train cards, claim routes and connect cities across the map. Easy to learn, 2 to 5 players aged 8 and up, 30 to 60 minutes.',
    perfectFor: ['Family game night', 'Evening with friends', 'Rainy afternoon'],
    keyFeatures: [{ icon: 'users', text: '2 to 5 players, 8+' }, { icon: 'clock', text: '30 to 60 minutes' }, { icon: 'award', text: 'Game of the Year winner' }, { icon: 'feather', text: 'Easy to learn' }],
    goodToKnow: ['2 to 5 players, 8+, 30 to 60 minutes, English edition.', BOARD_GAME_CARE, KEEP_DRY],
    keywords: ['ticket to ride', 'board game', 'trains', 'family game', 'strategy game', 'games night', 'kids'],
  },
  'LOC-GAM-058': {
    name: 'Exploding Kittens party pack',
    shortDesc: 'Draw cards and avoid the exploding kitten — chaos for up to 10.',
    description: 'A fast, hilarious card game of strategy and luck where you try not to draw the exploding kitten. Rounds take about 15 minutes, for 2 to 10 players aged 7 and up.',
    perfectFor: ['Party with friends', 'Family evening', 'Quick game before dinner'],
    keyFeatures: [{ icon: 'users', text: '2 to 10 players, 7+' }, { icon: 'clock', text: 'Rounds of about 15 minutes' }, { icon: 'zap', text: 'Fast and funny' }, { icon: 'book', text: 'English edition' }],
    goodToKnow: ['2 to 10 players, 7+, about 15 minutes, English edition.', BOARD_GAME_CARE, KEEP_DRY],
    keywords: ['exploding kittens', 'card game', 'party game', 'family game', 'games night', 'kids', 'funny'],
  },
  'LOC-GAM-059': {
    name: 'UNO Party!',
    shortDesc: 'The classic UNO, made for big groups of 6 to 14.',
    description: 'A large-group version of UNO with team play and special party cards. Perfect for birthdays, office parties and big family gatherings — 6 to 14 players aged 7 and up.',
    perfectFor: ['Birthday party', 'Office party', 'Big family gathering'],
    keyFeatures: [{ icon: 'users', text: '6 to 14 players, 7+' }, { icon: 'zap', text: 'Team play and party cards' }, { icon: 'clock', text: 'About 30 minutes' }, { icon: 'feather', text: 'Everyone knows the rules' }],
    goodToKnow: ['6 to 14 players, 7+, about 30 minutes, English edition.', BOARD_GAME_CARE, KEEP_DRY],
    keywords: ['uno', 'uno party', 'card game', 'party game', 'family game', 'big group', 'games night', 'kids'],
  },
  'LOC-GAM-060': {
    name: 'Ultimate Werewolf party game',
    shortDesc: 'Find the hidden werewolves — bluffing fun for 5 to 25 players.',
    description: 'A social deduction game where villagers try to unmask the werewolves hiding among them, guided by a moderator. Great for big groups, about 30 minutes, 5 to 25 players aged 8 and up.',
    perfectFor: ['Big group party', 'Evening with friends', 'Team-building night'],
    keyFeatures: [{ icon: 'users', text: '5 to 25 players, 8+' }, { icon: 'clock', text: 'About 30 minutes' }, { icon: 'zap', text: 'Bluffing and laughs' }, { icon: 'book', text: 'English edition' }],
    goodToKnow: ['5 to 25 players, 8+, about 30 minutes, English edition.', 'One player acts as moderator (free companion app).', BOARD_GAME_CARE],
    keywords: ['werewolf', 'ultimate werewolf', 'mafia', 'party game', 'social deduction', 'big group', 'games night', 'card game'],
  },
  'LOC-GAM-061': {
    name: 'The Mind card game',
    shortDesc: 'Play your cards in order — without saying a word.',
    description: 'A small cooperative card game: as a team, play numbered cards in ascending order without talking. Surprising, quick (about 20 minutes) and great for 2 to 4 players aged 8 and up.',
    perfectFor: ['Game night for 2 to 4', 'Couple\u2019s evening', 'Café or travel game'],
    keyFeatures: [{ icon: 'users', text: '2 to 4 players, 8+' }, { icon: 'clock', text: 'About 20 minutes' }, { icon: 'award', text: 'Cooperative: win together' }, { icon: 'feather', text: 'Fits in a pocket' }],
    goodToKnow: ['2 to 4 players, 8+, about 20 minutes, English edition.', BOARD_GAME_CARE, KEEP_DRY],
    keywords: ['the mind', 'card game', 'cooperative game', 'family game', 'games night', 'small group'],
  },
  'LOC-GAM-062': {
    name: 'Cards Against Humanity',
    shortDesc: 'The outrageous party game for adults only.',
    description: 'Fill in the blanks with the funniest — and most shocking — answer cards. A party game for adults (17+), from 4 to 30 players. Not for the easily offended.',
    perfectFor: ['Adults-only party', 'Evening with friends', 'Big group night'],
    keyFeatures: [{ icon: 'users', text: '4 to 30 players, 17+' }, { icon: 'package', text: '600 cards' }, { icon: 'zap', text: 'Outrageous humour' }, { icon: 'book', text: 'English edition' }],
    goodToKnow: ['Adults only (17+): mature and explicit content.', '4 to 30 players, 30 to 90 minutes, English edition.', BOARD_GAME_CARE],
    keywords: ['cards against humanity', 'party game', 'adult game', 'card game', 'games night', 'big group', 'funny'],
  },
  'LOC-GAM-063': {
    name: 'Risk board game',
    shortDesc: 'The classic game of world conquest and strategy.',
    description: 'Command your armies, roll the dice and conquer the world — or play secret missions. A long, competitive strategy game for 2 to 5 players aged 10 and up, about 1 to 2 hours.',
    perfectFor: ['Long game night', 'Rainy weekend', 'Strategy lovers'],
    keyFeatures: [{ icon: 'users', text: '2 to 5 players, 10+' }, { icon: 'clock', text: '1 to 2 hours' }, { icon: 'award', text: 'Classic and secret-mission modes' }, { icon: 'package', text: '300 army figures' }],
    goodToKnow: ['2 to 5 players, 10+, 1 to 2 hours, English edition.', BOARD_GAME_CARE, KEEP_DRY],
    keywords: ['risk', 'board game', 'strategy game', 'war game', 'world conquest', 'games night', 'hasbro'],
  },
};
