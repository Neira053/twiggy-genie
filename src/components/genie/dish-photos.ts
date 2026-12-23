/**
 * Real photos for the 46 dishes in the dataset, which ships no images. Each is a
 * freely licensed photo from Wikimedia Commons, credited on /credits, and picked
 * by looking at it so a veg dish never shows meat or egg. A photo shows a typical
 * plate of the dish, not the restaurant's own. Dishes with no photo, or a photo
 * that fails to load, fall back to their sketch.
 */

export const LICENSES = {
  CC0: "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
  "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
  "CC BY-SA 2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
  "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
  GFDL: "https://www.gnu.org/licenses/fdl-1.3.html",
} as const;
export type License = keyof typeof LICENSES;

/** Commons path ("<hash dirs>/<file name>"), author, license. */
type Entry = readonly [path: string, author: string, license: License];

const VEG_BIRYANI: Entry = ["0/09/Vegetable_Biryani_IMG_001.jpg", "Phadke09", "CC BY-SA 4.0"];

export const DISH_PHOTOS: Record<string, Entry> = {
  // South Indian
  "Masala Dosa": ["b/ba/Masala_Dosa_2023.jpg", "Yakshitha", "CC BY-SA 4.0"],
  "Mysore Masala Dosa": ["2/29/Mysore_Masala_Dosa_2026_01.jpg", "Shruti.shah", "CC BY-SA 4.0"],
  "Idli Sambar": ["1/11/Idli_Sambar.JPG", "Soumya dey at English Wikipedia", "CC BY-SA 3.0"],
  "Medu Vada": ["1/1b/Medu_Vada.JPG", "Lubnakarim06", "CC BY-SA 4.0"],
  "Rava Upma": ["8/86/A_photo_of_Upma.jpg", "Thamizhpparithi Maari", "CC BY-SA 4.0"],
  "Lemon Rice": ["f/f0/Chitranna_(Lemon_Rice)_prepared_by_an_indian_woman.jpg", "Dahivada", "GFDL"],
  "Chettinad Chicken": ["d/db/Chettinad_Chicken_Fry-Home-AndhraPradesh-005.jpg", "M N Swarna", "CC BY-SA 4.0"],
  // Indo-Chinese
  "Veg Manchurian": ["f/f9/Delicious_Gobi_Manchurian.jpg", "Ranjitkumardharshini", "CC0"],
  "Kung Pao Chicken": ["c/c2/Kung-pao-shanghai.jpg", "Steven G. Johnson", "CC BY-SA 3.0"],
  "Chilli Paneer": ["9/96/A_full_plate_chilli_paneer_in_Kolkata,_West_Bengal.jpg", "Billjones94", "CC BY-SA 4.0"],
  "Schezwan Fried Rice": ["6/63/Spicy_Schezwan_fried_rice.jpg", "Vinodbharani27", "CC BY-SA 4.0"],
  "Egg Fried Rice": ["b/b5/Indian-Style_Egg_Fried_Rice.jpg", "AnsLibFan", "CC BY-SA 4.0"],
  "Veg Hakka Noodles": ["3/39/Hakka_Noodles_tossed_with_Veggies.jpg", "Kavaljeet Singh", "CC BY-SA 4.0"],
  // Biryani
  "Paneer Biryani": VEG_BIRYANI,
  "Veg Dum Biryani": VEG_BIRYANI,
  "Egg Biryani": ["1/1e/Egg_biriyani_kerala_style.jpg", "Afsalmuttikkal", "CC BY-SA 4.0"],
  "Mutton Biryani": ["1/1a/Kolkata_mutton_biryani.jpg", "DeepanjanGhosh", "CC BY-SA 4.0"],
  "Hyderabadi Chicken Biryani": [
    "7/7c/Hyderabadi_Chicken_Biryani.jpg",
    "Garrett Ziegler from New York, United States",
    "CC BY 2.0",
  ],
  // Street food
  "Pav Bhaji": ["4/4a/Bambayya_Pav_bhaji.jpg", "Rupali Banarase", "CC BY-SA 4.0"],
  "Vada Pav": ["4/4e/Vada_Pav-Indian_street_food.JPG", "Rutvi Mistry", "CC BY-SA 4.0"],
  "Pani Puri": ["e/e9/Pani_Puri1.JPG", "Sruthi612", "CC BY-SA 4.0"],
  Dabeli: ["6/62/Daabeli.JPG", "Kanikatwl", "CC BY-SA 4.0"],
  "Bhel Puri": ["4/45/Behael_Puri_(6105489342).jpg", "Barry Pousman from New York, NY", "CC BY 2.0"],
  "Chicken Kathi Roll": ["f/fc/Kolkata_Rolls.jpg", "Satyajit Dhawale (Satyajit888)", "CC BY-SA 4.0"],
  // Healthy
  "Sprouts Chaat": ["4/4f/Sprouted_Moong_Salad.JPG", "Abhijit Patil", "CC BY-SA 4.0"],
  "Paneer Tikka Salad": ["f/f2/Paneer_tikka.jpg", "Meghana Mohanty", "CC BY-SA 4.0"],
  "Millet Khichdi": ["6/63/Dall_Khichdi.jpg", "Rpande", "CC BY-SA 4.0"],
  "Grilled Chicken Bowl": [
    "f/fe/Grilled_Chicken_Burrito_Bowl_(28981790215).jpg",
    "Sharon Chen from Austin, United States",
    "CC BY 2.0",
  ],
  "Quinoa Salad": ["e/e1/Summer_Quinoa_Salad_(Vegan)_(7475479352).jpg", "Jennifer from Vancouver, Canada", "CC BY 2.0"],
  // Desserts
  Rasmalai: ["a/ae/Ras_Malai_2.JPG", "Shaharbano", "CC BY-SA 4.0"],
  "Fruit Custard": ["7/72/Fruit_custard.JPG", "Deepesh chadha", "CC BY-SA 4.0"],
  "Peanut Chikki": ["6/6c/Peanut_Chikki.JPG", "Zeel Patel", "CC BY-SA 4.0"],
  "Gulab Jamun": ["c/c1/Gulab-jamun-wallpaper-1.jpg", "Sapra5379", "CC BY-SA 4.0"],
  "Chocolate Brownie": ["6/68/Chocolatebrownie.JPG", "Ɱ", "CC BY-SA 3.0"],
  // North Indian
  "Jeera Rice": ["5/5e/Jeera-rice.JPG", "Sonia Goyal", "CC BY-SA 2.0"],
  "Chole Bhature": ["9/9e/Chole_Bhature_from_Nagpur.JPG", "Dheerajk88", "CC BY-SA 4.0"],
  "Dal Makhani": ["6/69/Punjabi_style_Dal_Makhani.jpg", "Radhikamprabhu82", "CC BY-SA 4.0"],
  "Aloo Paratha": ["e/ea/Aloo_Paratha.jpg", "Gannu03", "CC BY-SA 4.0"],
  "Rogan Josh": ["6/67/Rogan_Josh_Kashmiri.jpg", "Spice Eats", "CC BY 3.0"],
  "Butter Chicken": [
    "4/41/Butter_Chicken_&_Butter_Naan_-_Home_-_Chandigarh_-_India_-_0006.jpg",
    "Yuvraj Singh 97",
    "CC BY-SA 4.0",
  ],
  "Paneer Butter Masala": ["5/5c/Paneer_Makhani_Veggie.jpeg", "Charvi Kakwani", "CC BY-SA 4.0"],
  "Kadai Paneer": ["7/7d/Kadai_Paneer-Delhi-12.jpg", "Koynadalmia", "CC BY-SA 4.0"],
  // Coastal
  "Veg Thali (Coastal)": ["6/6f/Tamil_Nadu's_Veg_Thali.jpg", "Lokeswaran Kaliyappan", "CC BY-SA 4.0"],
  "Fish Fry": ["e/e2/South-Indian_Masala_Fish_Fry.jpg", "Udaykumar236", "CC BY-SA 4.0"],
  "Crab Masala": ["5/5d/Crab_masala.jpg", "Kajori.p", "CC BY-SA 4.0"],
  "Prawn Curry": ["1/14/Goan_prawn_curry.jpg", "Schellack at English Wikipedia", "CC BY 3.0"],
};

export type DishPhoto = {
  dish: string;
  src: string;
  page: string;
  author: string;
  license: License;
  licenseUrl: string;
  credit: string;
};

/** Wikimedia standard thumbnail widths: 250 for dish cards, 120 for small lists. */
export type PhotoWidth = 120 | 250;
const COMMONS = "https://upload.wikimedia.org/wikipedia/commons/thumb";

/** "Masala Dosa (Large)" and "Idli Sambar (Combo)" are sizes of one dish. */
export function baseDishName(name: string): string {
  return name.replace(/(\s*\((?:regular|large|combo|special)\))+$/i, "").trim();
}

function toPhoto(dish: string, [path, author, license]: Entry, width: PhotoWidth): DishPhoto {
  const slash = path.lastIndexOf("/");
  const dirs = path.slice(0, slash);
  const file = encodeURIComponent(path.slice(slash + 1));
  return {
    dish,
    src: `${COMMONS}/${dirs}/${file}/${width}px-${file}`,
    page: `https://commons.wikimedia.org/wiki/File:${file}`,
    author,
    license,
    licenseUrl: LICENSES[license],
    credit: `Photo: ${author}, ${license}, via Wikimedia Commons`,
  };
}

export function dishPhoto(name: string, width: PhotoWidth = 250): DishPhoto | undefined {
  const dish = baseDishName(name);
  const entry = DISH_PHOTOS[dish];
  return entry && toPhoto(dish, entry, width);
}

/** One row per photo, for the credits page. */
export function allDishPhotos(width: PhotoWidth = 120): DishPhoto[] {
  return Object.entries(DISH_PHOTOS).map(([dish, entry]) => toPhoto(dish, entry, width));
}
