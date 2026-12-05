export const categories = [
  ['produce', 'Fruits & vegetables', 'avocado', '#eaf1db'],
  ['dairy', 'Dairy & breakfast', 'milk', '#e8eff8'],
  ['snacks', 'Snacks', 'chips', '#fae9e1'],
  ['drinks', 'Beverages', 'juice', '#fbefdb'],
  ['grocery', 'Grocery essentials', 'rice', '#f5eadf'],
  ['care', 'Personal care', 'wash', '#f8e8ed'],
  ['home', 'Household', 'cleaner', '#e3f1ee'],
  ['wellness', 'Wellness', 'vitamin', '#eeeaf7'],
  ['gifts', 'Gifts', 'gift', '#e8efd9'],
] as const;
export type Category = typeof categories[number][0];
export const products = [
  { id: 'bananas', name: 'Robusta bananas', brand: 'Fresh produce', category: 'produce', size: '6 pcs', units: 6, measure: 'pc', pricePaise: 5800, image: 'banana', tags: ['fruit', 'banana', 'fresh'], group: 'banana' },
  { id: 'avocados', name: 'Hass avocados', brand: 'Fresh produce', category: 'produce', size: '2 pcs', units: 2, measure: 'pc', pricePaise: 14800, image: 'avocado', tags: ['fruit', 'fresh'], group: 'avocado' },
  { id: 'tomatoes', name: 'Vine tomatoes', brand: 'Fresh produce', category: 'produce', size: '500 g', units: 500, measure: 'g', pricePaise: 4600, image: 'tomato', tags: ['vegetable', 'fresh'], group: 'tomato' },
  { id: 'milk', name: 'Taaza toned milk', brand: 'Amul', category: 'dairy', size: '500 ml', units: 500, measure: 'ml', pricePaise: 3600, image: 'milk', tags: ['milk', 'pasteurized'], group: 'milk' },
  { id: 'butter', name: 'Pasteurised butter', brand: 'Amul', category: 'dairy', size: '100 g', units: 100, measure: 'g', pricePaise: 6800, image: 'butter', tags: ['milk', 'salt'], group: 'butter' },
  { id: 'ridge-chips', name: 'Classic salted potato chips', brand: 'Lay’s', category: 'snacks', size: '100 g', units: 100, measure: 'g', pricePaise: 7900, image: 'chips', tags: ['potato', 'salt', 'vegetarian'], group: 'salt-chips' },
  { id: 'classic-chips', name: 'Original salted potato chips', brand: 'Bingo!', category: 'snacks', size: '100 g', units: 100, measure: 'g', pricePaise: 4900, image: 'bingo', tags: ['potato', 'salt', 'vegetarian'], group: 'salt-chips' },
  { id: 'oats', name: 'Wholegrain oats', brand: 'Quaker', category: 'grocery', size: '500 g', units: 500, measure: 'g', pricePaise: 14900, image: 'oats', tags: ['oats', 'wholegrain', 'breakfast'], group: 'oats' },
  { id: 'oats-value', name: 'Natural rolled oats', brand: 'Saffola', category: 'grocery', size: '500 g', units: 500, measure: 'g', pricePaise: 10900, image: 'saffola', tags: ['oats', 'wholegrain', 'breakfast'], group: 'oats' },
  { id: 'orange-juice', name: 'Orange Delight juice', brand: 'Tropicana', category: 'drinks', size: '200 ml', units: 200, measure: 'ml', pricePaise: 9900, image: 'juice', tags: ['orange', 'juice', 'fruit'], group: 'orange' },
  { id: 'orange-juice-value', name: 'Fruit Power orange juice', brand: 'Real', category: 'drinks', size: '200 ml', units: 200, measure: 'ml', pricePaise: 6900, image: 'real-juice', tags: ['orange', 'juice', 'fruit'], group: 'orange' },
  { id: 'period-pads', name: 'Ultra Clean period pads', brand: 'Whisper', category: 'care', size: '10 pcs', units: 10, measure: 'pc', pricePaise: 12900, image: 'pads', tags: ['period', 'menstrual', 'sanitary', 'cotton'], group: 'pads', sensitive: true },
  { id: 'body-wash', name: 'Deeply nourishing body wash', brand: 'Dove', category: 'care', size: '250 ml', units: 250, measure: 'ml', pricePaise: 18900, image: 'wash', tags: ['body wash', 'cleanser'], group: 'wash' },
  { id: 'pregnancy-test', name: 'Pregnancy test kit', brand: 'Prega News', category: 'wellness', size: '1 kit', units: 1, measure: 'kit', pricePaise: 9800, image: 'test', tags: ['pregnancy', 'test', 'personal'], group: 'test', sensitive: true },
  { id: 'vitamins', name: 'Daily multivitamin tablets', brand: 'Supradyn', category: 'wellness', size: '15 pcs', units: 15, measure: 'pc', pricePaise: 27900, image: 'vitamin', tags: ['vitamin', 'wellness'], group: 'vitamin', sensitive: true },
  { id: 'surface-spray', name: 'Citrus surface cleaner', brand: 'Lizol', category: 'home', size: '500 ml', units: 500, measure: 'ml', pricePaise: 13900, image: 'cleaner', tags: ['citrus', 'floor', 'cleaning'], group: 'cleaner' },
  { id: 'paper-rolls', name: 'Klassic toilet paper rolls', brand: 'Origami', category: 'home', size: '2 pcs', units: 2, measure: 'pc', pricePaise: 8900, image: 'tissue', tags: ['paper', 'tissue'], group: 'tissue' },
  { id: 'gift-box', name: 'Celebrations gift box', brand: 'Cadbury', category: 'gifts', size: '1 box', units: 1, measure: 'box', pricePaise: 34900, image: 'gift', tags: ['gift', 'celebration'], group: 'gift' },
  { id: 'basmati', name: 'Original basmati rice', brand: 'Daawat', category: 'grocery', size: '1 kg', units: 1000, measure: 'g', pricePaise: 16900, image: 'rice', tags: ['rice', 'grain', 'basmati'], group: 'rice' },
] satisfies Product[];
export type Product = { id: string; name: string; brand: string; category: Category; size: string; units: number; measure: string; pricePaise: number; image: string; tags: string[]; group: string; sensitive?: boolean };
export const feePaise = 1900;
