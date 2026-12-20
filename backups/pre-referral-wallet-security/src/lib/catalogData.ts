export const PRODUCT_PHOTO_PRESETS = [
  {
    label: "Sona Masoori Rice",
    category: "Grains & Rice",
    url: "/src/assets/images/rice_bag_studio_1797244044380.jpg",
  },
  {
    label: "Farm Tomatoes & Okra",
    category: "Vegetables",
    url: "/src/assets/images/tomatoes_okra_basket_1797244043038.jpg",
  },
  {
    label: "Turmeric & Whole Spices",
    category: "Spices",
    url: "/src/assets/images/turmeric_spice_bowls_1797244043489.jpg",
  },
  {
    label: "Farm Milk & Desi Ghee",
    category: "Dairy",
    url: "/src/assets/images/farm_milk_ghee_1797244045191.jpg",
  },
  {
    label: "Ripe Mangoes & Bananas",
    category: "Fruits",
    url: "/src/assets/images/village_mangoes_bananas_1797244043569.jpg",
  },
  {
    label: "Toor Dal & Sea Salt",
    category: "Daily Needs",
    url: "/src/assets/images/dal_salt_jars_1797244045361.jpg",
  },
  {
    label: "Fresh Produce & Honey",
    category: "Vegetables",
    url: "/src/assets/images/category_fresh_produce_1797243015720.jpg",
  },
  {
    label: "Village Harvest Basket",
    category: "Vegetables",
    url: "/src/assets/images/hero_village_market_1797243014378.jpg",
  },
];

export interface StarterProduct {
  id: string;
  name: string;
  price: number;
  unit: string;
  inventoryCount: number;
  category: string;
  description: string;
  imageUrl: string;
}

export const STARTER_PRODUCTS: StarterProduct[] = [
  {
    id: "starter-sona-masoori-rice",
    name: "Premium Sona Masoori Rice",
    price: 68,
    unit: "1 kg",
    inventoryCount: 45,
    category: "Grains & Rice",
    description: "Aged, aromatic, lightweight white rice harvested from local paddy fields—ideal for everyday meals.",
    imageUrl: "/src/assets/images/rice_bag_studio_1797244044380.jpg",
  },
  {
    id: "starter-farm-tomatoes",
    name: "Vine-Ripened Farm Tomatoes",
    price: 38,
    unit: "1 kg",
    inventoryCount: 32,
    category: "Vegetables",
    description: "Juicy, hand-picked red village tomatoes delivered fresh every morning from nearby growers.",
    imageUrl: "/src/assets/images/tomatoes_okra_basket_1797244043038.jpg",
  },
  {
    id: "starter-turmeric-spices",
    name: "Pure Haldi & Village Spice Combo",
    price: 125,
    unit: "250 g",
    inventoryCount: 28,
    category: "Spices",
    description: "Sun-dried golden turmeric powder, aromatic cumin seeds, and red chilli milled fresh in small batches.",
    imageUrl: "/src/assets/images/turmeric_spice_bowls_1797244043489.jpg",
  },
  {
    id: "starter-farm-milk-ghee",
    name: "Pure Farm Cow Milk & Desi Ghee",
    price: 95,
    unit: "1 L",
    inventoryCount: 18,
    category: "Dairy",
    description: "Unadulterated A2 morning farm milk and slow-simmered bilona desi ghee from grass-fed village cows.",
    imageUrl: "/src/assets/images/farm_milk_ghee_1797244045191.jpg",
  },
  {
    id: "starter-sweet-mangoes",
    name: "Orchard Ripe Mangoes & Bananas",
    price: 140,
    unit: "1 kg",
    inventoryCount: 24,
    category: "Fruits",
    description: "Naturally ripened sweet village mangoes and farm bananas picked straight from local orchards.",
    imageUrl: "/src/assets/images/village_mangoes_bananas_1797244043569.jpg",
  },
  {
    id: "starter-toor-dal",
    name: "Unpolished Yellow Toor Dal",
    price: 155,
    unit: "1 kg",
    inventoryCount: 40,
    category: "Grains & Rice",
    description: "Protein-rich farm-grown yellow lentils cleaned and packed without artificial polish.",
    imageUrl: "/src/assets/images/dal_salt_jars_1797244045361.jpg",
  },
  {
    id: "starter-raw-honey-basket",
    name: "Raw Forest Honey & Fresh Veggies",
    price: 210,
    unit: "500 g",
    inventoryCount: 15,
    category: "Daily Needs",
    description: "Unfiltered multiflora raw honey paired with seasonal garden vegetables from local farms.",
    imageUrl: "/src/assets/images/category_fresh_produce_1797243015720.jpg",
  },
  {
    id: "starter-crystal-salt",
    name: "Natural Crystal Sea Salt",
    price: 28,
    unit: "1 kg",
    inventoryCount: 60,
    category: "Daily Needs",
    description: "Sun-evaporated pure crystal sea salt for everyday traditional cooking and pickling.",
    imageUrl: "/src/assets/images/dal_salt_jars_1797244045361.jpg",
  },
];

export function matchGroceryPhoto(name?: string, category?: string): string {
  const text = `${name || ""} ${category || ""}`.toLowerCase();

  if (text.includes("rice") || text.includes("basmati") || text.includes("wheat") || text.includes("atta") || text.includes("grain")) {
    return "/src/assets/images/rice_bag_studio_1797244044380.jpg";
  }
  if (text.includes("salt") || text.includes("dal") || text.includes("lentil") || text.includes("pulse") || text.includes("sugar")) {
    return "/src/assets/images/dal_salt_jars_1797244045361.jpg";
  }
  if (text.includes("tomato") || text.includes("okra") || text.includes("veg") || text.includes("spinach") || text.includes("onion") || text.includes("potato")) {
    return "/src/assets/images/tomatoes_okra_basket_1797244043038.jpg";
  }
  if (text.includes("spice") || text.includes("turmeric") || text.includes("haldi") || text.includes("chilli") || text.includes("masala") || text.includes("cumin")) {
    return "/src/assets/images/turmeric_spice_bowls_1797244043489.jpg";
  }
  if (text.includes("milk") || text.includes("ghee") || text.includes("dairy") || text.includes("curd") || text.includes("paneer") || text.includes("butter")) {
    return "/src/assets/images/farm_milk_ghee_1797244045191.jpg";
  }
  if (text.includes("mango") || text.includes("banana") || text.includes("fruit") || text.includes("apple") || text.includes("orange")) {
    return "/src/assets/images/village_mangoes_bananas_1797244043569.jpg";
  }
  return "/src/assets/images/category_fresh_produce_1797243015720.jpg";
}
