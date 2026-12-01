import { ALL_TARGET_APPS, type AppCategory, type TargetApp } from '../types.ts';

export interface AppRegistryEntry {
  name: TargetApp;
  category: AppCategory;
  tagline: string;
  packageName: string;
  /** Native OS URI scheme (e.g. zomato://, olacabs://, whatsapp://send, upi://pay) */
  nativeScheme: string;
  /** Always false: 58-App Hub operates with ZERO third-party app API keys */
  requiresExternalApiKey: false;
  executionStrategy: 'accessibility_plus_intent';
  defaultButtons: string[];
  requiresCheckoutStop: boolean;
  sampleCommand: string;
  buildNativeUri?: (payload: string, target?: string) => string;
  buildDeepLink: (payload: string, target?: string) => string;
}

export const APP_CATEGORIES: AppCategory[] = [
  'Food & Dining',
  'Grocery & Quick Commerce',
  'Cabs & Travel',
  'Shopping',
  'Payments & Utilities',
  'Entertainment & Social',
  'Productivity & AI',
];

const q = (text: string) => encodeURIComponent((text || '').trim().slice(0, 200));

function extractPhoneDigits(target?: string): string {
  const digits = (target || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits.length >= 10 ? digits : '';
}

function extractInrAmount(text: string): string {
  const match = text.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)/i);
  if (match?.[1]) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val > 0) return val.toFixed(2);
  }
  return '';
}

interface RawAppConfig {
  name: TargetApp;
  category: AppCategory;
  tagline: string;
  packageName: string;
  nativeScheme: string;
  defaultButtons: string[];
  requiresCheckoutStop: boolean;
  sampleCommand: string;
  buildNativeUri?: (payload: string, target?: string) => string;
  buildDeepLink: (payload: string, target?: string) => string;
}

const RAW_APP_REGISTRY: RawAppConfig[] = [
  // A. Food Delivery & Dining
  {
    name: 'Zomato',
    category: 'Food & Dining',
    tagline: 'Food delivery, dining out',
    packageName: 'com.application.zomato',
    nativeScheme: 'zomato://',
    defaultButtons: ['Search', 'Add', 'View Cart', 'Next'],
    requiresCheckoutStop: true,
    sampleCommand: 'Zomato se Hyderabadi Biryani order kar do',
    buildNativeUri: (p) => `zomato://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.zomato.com/search?q=${q(p)}`,
  },
  {
    name: 'Swiggy',
    category: 'Food & Dining',
    tagline: 'Food delivery, Dineout',
    packageName: 'in.swiggy.android',
    nativeScheme: 'swiggy://',
    defaultButtons: ['Search', 'Add', 'View Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Swiggy par Masala Dosa search aur cart ready karo',
    buildNativeUri: (p) => `swiggy://explore?query=${q(p)}`,
    buildDeepLink: (p) => `https://www.swiggy.com/search?query=${q(p)}`,
  },
  {
    name: "Domino's Pizza",
    category: 'Food & Dining',
    tagline: 'Direct pizza ordering',
    packageName: 'com.Dominos',
    nativeScheme: 'dominos://',
    defaultButtons: ['Add to Cart', 'View Cart', 'Checkout'],
    requiresCheckoutStop: true,
    sampleCommand: "Domino's Pizza se Farmhouse Pizza add karo",
    buildNativeUri: () => 'dominos://order',
    buildDeepLink: () => 'https://pizzaonline.dominos.co.in/',
  },
  {
    name: "McDonald's",
    category: 'Food & Dining',
    tagline: 'Fast food delivery',
    packageName: 'com.mcdonalds.mobileapp',
    nativeScheme: 'mcdelivery://',
    defaultButtons: ['Search', 'Add', 'View Bag'],
    requiresCheckoutStop: true,
    sampleCommand: "McDonald's se McAloo Tikki meal ready karo",
    buildNativeUri: () => 'mcdelivery://menu',
    buildDeepLink: () => 'https://www.mcdelivery.co.in/',
  },
  {
    name: 'EatSure',
    category: 'Food & Dining',
    tagline: 'Multi-brand food delivery',
    packageName: 'com.done.faasos',
    nativeScheme: 'eatsure://',
    defaultButtons: ['Search', 'Add', 'Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'EatSure par healthy bowl check karo',
    buildNativeUri: (p) => `eatsure://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.eatsure.com/search?q=${q(p)}`,
  },
  {
    name: 'Behrouz Biryani',
    category: 'Food & Dining',
    tagline: 'Specialty biryani booking',
    packageName: 'com.behrouzbiryani',
    nativeScheme: 'behrouz://',
    defaultButtons: ['Search', 'Add', 'View Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Behrouz Biryani se Dum Gosht Biryani add karo',
    buildNativeUri: () => 'behrouz://menu',
    buildDeepLink: () => 'https://www.behrouzbiryani.com/',
  },
  {
    name: 'Faasos',
    category: 'Food & Dining',
    tagline: 'Wraps and fast food',
    packageName: 'com.faasos.app',
    nativeScheme: 'faasos://',
    defaultButtons: ['Search', 'Add', 'Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Faasos se Paneer Signature Wrap order ready karo',
    buildNativeUri: () => 'faasos://menu',
    buildDeepLink: () => 'https://www.eatsure.com/faasos',
  },
  {
    name: 'Magicpin',
    category: 'Food & Dining',
    tagline: 'Local dining and shopping deals',
    packageName: 'com.magicpin.local',
    nativeScheme: 'magicpin://',
    defaultButtons: ['Search', 'Claim', 'Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Magicpin par near me dining deals dhoondho',
    buildNativeUri: (p) => `magicpin://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://magicpin.in/search?q=${q(p)}`,
  },

  // B. Grocery & Quick Commerce
  {
    name: 'Blinkit',
    category: 'Grocery & Quick Commerce',
    tagline: 'Instant 10-min grocery',
    packageName: 'com.grofers.customerapp',
    nativeScheme: 'blinkit://',
    defaultButtons: ['Search', 'ADD', 'View Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Blinkit se doodh, bread aur anda add karo',
    buildNativeUri: (p) => `blinkit://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://blinkit.com/s/?q=${q(p)}`,
  },
  {
    name: 'Zepto',
    category: 'Grocery & Quick Commerce',
    tagline: 'Quick 10-min grocery delivery',
    packageName: 'com.zeptoconsumerapp',
    nativeScheme: 'zepto://',
    defaultButtons: ['Search', 'Add', 'View Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Zepto se cold coffee aur snacks manga do',
    buildNativeUri: (p) => `zepto://search?query=${q(p)}`,
    buildDeepLink: (p) => `https://www.zeptonow.com/search?query=${q(p)}`,
  },
  {
    name: 'Instamart (Swiggy)',
    category: 'Grocery & Quick Commerce',
    tagline: 'Grocery & daily essentials',
    packageName: 'in.swiggy.android',
    nativeScheme: 'swiggy://instamart',
    defaultButtons: ['Search', 'Add', 'Go to Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Swiggy Instamart par sabzi aur fruits add karo',
    buildNativeUri: (p) => `swiggy://instamart/search?query=${q(p)}`,
    buildDeepLink: (p) => `https://www.swiggy.com/instamart/search?query=${q(p)}`,
  },
  {
    name: 'BigBasket',
    category: 'Grocery & Quick Commerce',
    tagline: 'Daily grocery & supermarket',
    packageName: 'com.bigbasket.mobileapp',
    nativeScheme: 'bigbasket://',
    defaultButtons: ['Search', 'Add', 'Basket'],
    requiresCheckoutStop: true,
    sampleCommand: 'BigBasket se aata aur chawal 5kg add karo',
    buildNativeUri: (p) => `bigbasket://search/?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.bigbasket.com/ps/?q=${q(p)}`,
  },
  {
    name: 'Amazon Fresh',
    category: 'Grocery & Quick Commerce',
    tagline: 'Grocery delivery',
    packageName: 'in.amazon.mShop.android.shopping',
    nativeScheme: 'com.amazon.mobile.shopping://',
    defaultButtons: ['Search', 'Add to Cart', 'Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Amazon Fresh par fresh vegetables search karo',
    buildNativeUri: (p) => `com.amazon.mobile.shopping://www.amazon.in/s?k=${q(p)}&i=nowstore`,
    buildDeepLink: (p) => `https://www.amazon.in/s?k=${q(p)}&i=nowstore`,
  },
  {
    name: 'Flipkart Minutes',
    category: 'Grocery & Quick Commerce',
    tagline: 'Flipkart Quick Commerce',
    packageName: 'com.flipkart.android',
    nativeScheme: 'flipkart://',
    defaultButtons: ['Search', 'Add', 'Go to Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Flipkart Minutes se charger aur snacks manga do',
    buildNativeUri: (p) => `flipkart://fk.dl/search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.flipkart.com/search?q=${q(p)}`,
  },
  {
    name: 'JioMart',
    category: 'Grocery & Quick Commerce',
    tagline: 'Groceries & daily needs',
    packageName: 'com.jpl.jiomart',
    nativeScheme: 'jiomart://',
    defaultButtons: ['Search', 'Add', 'Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'JioMart par monthly ration items add karo',
    buildNativeUri: (p) => `jiomart://search/${q(p)}`,
    buildDeepLink: (p) => `https://www.jiomart.com/search/${q(p)}`,
  },
  {
    name: 'Porter / Dunzo',
    category: 'Grocery & Quick Commerce',
    tagline: 'Local courier, pickup & drop',
    packageName: 'com.theporter.android.customerapp',
    nativeScheme: 'porter://',
    defaultButtons: ['Set Pickup', 'Proceed', 'Review'],
    requiresCheckoutStop: true,
    sampleCommand: 'Porter par parcel pickup aur drop book karne ke liye ready karo',
    buildNativeUri: () => 'porter://book',
    buildDeepLink: () => 'https://porter.in/',
  },

  // C. Cabs, Travel & Transit
  {
    name: 'Ola',
    category: 'Cabs & Travel',
    tagline: 'Cab, auto, bike booking',
    packageName: 'com.olacabs.customer',
    nativeScheme: 'olacabs://',
    defaultButtons: ['Search', 'Done', 'Confirm Pickup'],
    requiresCheckoutStop: true,
    sampleCommand: 'Ola book kar de airport ke liye',
    buildNativeUri: (p, t) =>
      `olacabs://app/launch?landing_page=bk&drop_name=${q(t || p)}`,
    buildDeepLink: () => 'https://book.olacabs.com/',
  },
  {
    name: 'Uber',
    category: 'Cabs & Travel',
    tagline: 'Cab & auto booking',
    packageName: 'com.ubercab',
    nativeScheme: 'uber://',
    defaultButtons: ['Where to', 'Confirm', 'Choose Ride'],
    requiresCheckoutStop: true,
    sampleCommand: 'Uber cab check karo Railway Station ke liye',
    buildNativeUri: (p, t) =>
      `uber://?action=setPickup&pickup=my_location&dropoff[formatted_address]=${q(t || p)}`,
    buildDeepLink: (p, t) =>
      `https://m.uber.com/looking?dropoff[formatted_address]=${q(t || p)}`,
  },
  {
    name: 'Rapido',
    category: 'Cabs & Travel',
    tagline: 'Bike taxi & auto',
    packageName: 'com.rapido.passenger',
    nativeScheme: 'rapido://',
    defaultButtons: ['Drop Location', 'Select Bike', 'Book'],
    requiresCheckoutStop: true,
    sampleCommand: 'Rapido bike taxi ready karo Metro station ke liye',
    buildNativeUri: () => 'rapido://open',
    buildDeepLink: () => 'https://www.rapido.bike/',
  },
  {
    name: 'Namma Yatri',
    category: 'Cabs & Travel',
    tagline: 'Open-network auto/cab',
    packageName: 'in.juspay.nammayatri',
    nativeScheme: 'nammayatri://',
    defaultButtons: ['Where to', 'Search Rides', 'Confirm'],
    requiresCheckoutStop: true,
    sampleCommand: 'Namma Yatri se auto search karo',
    buildNativeUri: () => 'nammayatri://open',
    buildDeepLink: () => 'https://nammayatri.in/',
  },
  {
    name: 'IRCTC Rail Connect',
    category: 'Cabs & Travel',
    tagline: 'Train ticket booking',
    packageName: 'cris.org.in.prs.ima',
    nativeScheme: 'irctc://',
    defaultButtons: ['Search Trains', 'Check Availability', 'Passenger Details'],
    requiresCheckoutStop: true,
    sampleCommand: 'IRCTC par Delhi se Mumbai ki trains check karo',
    buildNativeUri: () => 'irctc://train-search',
    buildDeepLink: () => 'https://www.irctc.co.in/nget/train-search',
  },
  {
    name: 'MakeMyTrip',
    category: 'Cabs & Travel',
    tagline: 'Flights, hotels, buses, trains',
    packageName: 'com.makemytrip',
    nativeScheme: 'mmt://',
    defaultButtons: ['Search', 'Select', 'Review Booking'],
    requiresCheckoutStop: true,
    sampleCommand: 'MakeMyTrip par Goa ke hotels aur flights dhoondho',
    buildNativeUri: () => 'mmt://home',
    buildDeepLink: () => 'https://www.makemytrip.com/',
  },
  {
    name: 'Goibibo',
    category: 'Cabs & Travel',
    tagline: 'Hotel & flight booking',
    packageName: 'com.goibibo',
    nativeScheme: 'goibibo://',
    defaultButtons: ['Search', 'Select Room', 'Review'],
    requiresCheckoutStop: true,
    sampleCommand: 'Goibibo par Jaipur mein budget hotel search karo',
    buildNativeUri: () => 'goibibo://home',
    buildDeepLink: () => 'https://www.goibibo.com/',
  },
  {
    name: 'Agoda',
    category: 'Cabs & Travel',
    tagline: 'Hotel & resort bookings',
    packageName: 'com.agoda.mobile.consumer',
    nativeScheme: 'agoda://',
    defaultButtons: ['Search', 'Choose Room', 'Next'],
    requiresCheckoutStop: true,
    sampleCommand: 'Agoda par Manali resorts check karo',
    buildNativeUri: (p) => `agoda://search?textToSearch=${q(p)}`,
    buildDeepLink: (p) => `https://www.agoda.com/search?textToSearch=${q(p)}`,
  },
  {
    name: 'Booking.com',
    category: 'Cabs & Travel',
    tagline: 'Global hotel & stay bookings',
    packageName: 'com.booking',
    nativeScheme: 'booking://',
    defaultButtons: ['Search', 'See availability', 'Reserve'],
    requiresCheckoutStop: true,
    sampleCommand: 'Booking.com par Dubai stays search karo',
    buildNativeUri: (p) => `booking://searchresults?ss=${q(p)}`,
    buildDeepLink: (p) => `https://www.booking.com/searchresults.html?ss=${q(p)}`,
  },
  {
    name: 'RedBus',
    category: 'Cabs & Travel',
    tagline: 'Bus ticket booking',
    packageName: 'in.redbus.android',
    nativeScheme: 'redbus://',
    defaultButtons: ['Search Buses', 'View Seats', 'Proceed'],
    requiresCheckoutStop: true,
    sampleCommand: 'RedBus par Pune se Bangalore Volvo bus check karo',
    buildNativeUri: () => 'redbus://home',
    buildDeepLink: () => 'https://www.redbus.in/',
  },
  {
    name: 'Ixigo',
    category: 'Cabs & Travel',
    tagline: 'Flights, trains, buses',
    packageName: 'com.ixigo.train.ixitrain',
    nativeScheme: 'ixigo://',
    defaultButtons: ['Search', 'Book', 'Continue'],
    requiresCheckoutStop: true,
    sampleCommand: 'Ixigo par PNR ya cheap flight check karo',
    buildNativeUri: () => 'ixigo://home',
    buildDeepLink: () => 'https://www.ixigo.com/',
  },

  // D. Shopping & E-Commerce
  {
    name: 'Amazon',
    category: 'Shopping',
    tagline: 'Online shopping & electronics',
    packageName: 'in.amazon.mShop.android.shopping',
    nativeScheme: 'com.amazon.mobile.shopping://',
    defaultButtons: ['Search', 'Add to Cart', 'Proceed to Buy'],
    requiresCheckoutStop: true,
    sampleCommand: 'Amazon par wireless earbuds ₹2000 ke andar search karo',
    buildNativeUri: (p) => `com.amazon.mobile.shopping://www.amazon.in/s?k=${q(p)}`,
    buildDeepLink: (p) => `https://www.amazon.in/s?k=${q(p)}`,
  },
  {
    name: 'Flipkart',
    category: 'Shopping',
    tagline: 'Shopping, phones & fashion',
    packageName: 'com.flipkart.android',
    nativeScheme: 'flipkart://',
    defaultButtons: ['Search', 'Add to cart', 'Go to cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Flipkart par iPhone cover search karo',
    buildNativeUri: (p) => `flipkart://fk.dl/search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.flipkart.com/search?q=${q(p)}`,
  },
  {
    name: 'Myntra',
    category: 'Shopping',
    tagline: 'Fashion & lifestyle',
    packageName: 'com.myntra.android',
    nativeScheme: 'myntra://',
    defaultButtons: ['Search', 'ADD TO BAG', 'GO TO BAG'],
    requiresCheckoutStop: true,
    sampleCommand: 'Myntra par black hoodie aur sneakers search karo',
    buildNativeUri: (p) => `myntra://myntra.com/${q(p).replace(/%20/g, '-')}`,
    buildDeepLink: (p) => `https://www.myntra.com/${q(p).replace(/%20/g, '-')}`,
  },
  {
    name: 'Ajio',
    category: 'Shopping',
    tagline: 'Clothing & footwear',
    packageName: 'com.ril.ajio',
    nativeScheme: 'ajio://',
    defaultButtons: ['Search', 'ADD TO BAG', 'VIEW BAG'],
    requiresCheckoutStop: true,
    sampleCommand: 'Ajio par denim jacket dikhao',
    buildNativeUri: (p) => `ajio://search?text=${q(p)}`,
    buildDeepLink: (p) => `https://www.ajio.com/search/?text=${q(p)}`,
  },
  {
    name: 'Meesho',
    category: 'Shopping',
    tagline: 'Affordable shopping',
    packageName: 'com.meesho.supply',
    nativeScheme: 'meesho://',
    defaultButtons: ['Search', 'Add to Cart', 'Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'Meesho par home decor items search karo',
    buildNativeUri: (p) => `meesho://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.meesho.com/search?q=${q(p)}`,
  },
  {
    name: 'Nykaa',
    category: 'Shopping',
    tagline: 'Beauty & skincare',
    packageName: 'com.fsn.nds',
    nativeScheme: 'nykaa://',
    defaultButtons: ['Search', 'Add to Bag', 'View Bag'],
    requiresCheckoutStop: true,
    sampleCommand: 'Nykaa par sunscreen aur face wash search karo',
    buildNativeUri: (p) => `nykaa://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.nykaa.com/search/result/?q=${q(p)}`,
  },
  {
    name: 'Tata Cliq',
    category: 'Shopping',
    tagline: 'Electronics & luxury fashion',
    packageName: 'com.tul.tatacliq',
    nativeScheme: 'tatacliq://',
    defaultButtons: ['Search', 'Add to Bag', 'Bag'],
    requiresCheckoutStop: true,
    sampleCommand: 'Tata Cliq par smartwatch offers check karo',
    buildNativeUri: () => 'tatacliq://home',
    buildDeepLink: (p) => `https://www.tatacliq.com/search/?searchCategory=all&text=${q(p)}`,
  },
  {
    name: 'FirstCry',
    category: 'Shopping',
    tagline: 'Baby & kids products',
    packageName: 'fc.admin.fcexpressadmin',
    nativeScheme: 'firstcry://',
    defaultButtons: ['Search', 'ADD TO CART', 'Go to Cart'],
    requiresCheckoutStop: true,
    sampleCommand: 'FirstCry par baby diapers aur wipes add karo',
    buildNativeUri: (p) => `firstcry://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.firstcry.com/search?q=${q(p)}`,
  },

  // E. Payments & Utilities (API-Free Native UPI Intents)
  {
    name: 'PhonePe',
    category: 'Payments & Utilities',
    tagline: 'UPI, bills, mobile recharges',
    packageName: 'com.phonepe.app',
    nativeScheme: 'phonepe://pay',
    defaultButtons: ['Proceed', 'Continue', 'Review'],
    requiresCheckoutStop: true,
    sampleCommand: 'PhonePe se electricity bill payment ke liye ready karo',
    buildNativeUri: (p, t) => {
      const am = extractInrAmount(p);
      const qs = new URLSearchParams({ tn: p.slice(0, 80) });
      if (t && t.includes('@')) qs.set('pa', t.trim());
      if (am) qs.set('am', am);
      qs.set('cu', 'INR');
      return `phonepe://pay?${qs.toString()}`;
    },
    buildDeepLink: () => 'https://www.phonepe.com/',
  },
  {
    name: 'Google Pay (GPay)',
    category: 'Payments & Utilities',
    tagline: 'UPI transfers & bill pay',
    packageName: 'com.google.android.apps.nbu.paisa.user',
    nativeScheme: 'tez://upi/pay',
    defaultButtons: ['Pay', 'Proceed', 'Verify'],
    requiresCheckoutStop: true,
    sampleCommand: 'GPay par ₹500 bhejne ke liye screen ready karo',
    buildNativeUri: (p, t) => {
      const am = extractInrAmount(p);
      const qs = new URLSearchParams({ tn: p.slice(0, 80), cu: 'INR' });
      if (t && t.includes('@')) qs.set('pa', t.trim());
      if (am) qs.set('am', am);
      return `tez://upi/pay?${qs.toString()}`;
    },
    buildDeepLink: () => 'https://pay.google.com/',
  },
  {
    name: 'Paytm',
    category: 'Payments & Utilities',
    tagline: 'Payments, wallet & FASTag',
    packageName: 'net.one97.paytm',
    nativeScheme: 'paytmmp://pay',
    defaultButtons: ['Proceed', 'Continue', 'Verify'],
    requiresCheckoutStop: true,
    sampleCommand: 'Paytm se mobile recharge ke liye screen ready karo',
    buildNativeUri: (p, t) => {
      const am = extractInrAmount(p);
      const qs = new URLSearchParams({ tn: p.slice(0, 80), cu: 'INR' });
      if (t && t.includes('@')) qs.set('pa', t.trim());
      if (am) qs.set('am', am);
      return `paytmmp://pay?${qs.toString()}`;
    },
    buildDeepLink: () => 'https://paytm.com/',
  },
  {
    name: 'CRED',
    category: 'Payments & Utilities',
    tagline: 'Credit card bills & rewards',
    packageName: 'com.dreamplug.androidapp',
    nativeScheme: 'cred://',
    defaultButtons: ['Pay Bill', 'Review', 'Continue'],
    requiresCheckoutStop: true,
    sampleCommand: 'CRED par credit card bill check karo',
    buildNativeUri: () => 'cred://home',
    buildDeepLink: () => 'https://cred.club/',
  },
  {
    name: 'BHIM UPI',
    category: 'Payments & Utilities',
    tagline: 'Government UPI app',
    packageName: 'in.org.npci.upiapp',
    nativeScheme: 'upi://pay',
    defaultButtons: ['Send', 'Proceed', 'Review'],
    requiresCheckoutStop: true,
    sampleCommand: 'BHIM UPI par transfer details ready karo',
    buildNativeUri: (p, t) => {
      const am = extractInrAmount(p);
      const qs = new URLSearchParams({ tn: p.slice(0, 80), cu: 'INR' });
      if (t && t.includes('@')) qs.set('pa', t.trim());
      if (am) qs.set('am', am);
      return `upi://pay?${qs.toString()}`;
    },
    buildDeepLink: () => 'https://www.bhimupi.org.in/',
  },

  // F. Entertainment & Social Media
  {
    name: 'YouTube',
    category: 'Entertainment & Social',
    tagline: 'Video streaming & search',
    packageName: 'com.google.android.youtube',
    nativeScheme: 'vnd.youtube://',
    defaultButtons: ['Search', 'Upload', 'Next', 'Publish'],
    requiresCheckoutStop: false,
    sampleCommand: 'YouTube par latest tech news play karo',
    buildNativeUri: (p) => `https://www.youtube.com/results?search_query=${q(p)}`,
    buildDeepLink: (p) => `https://www.youtube.com/results?search_query=${q(p)}`,
  },
  {
    name: 'Instagram',
    category: 'Entertainment & Social',
    tagline: 'Social media control & DMs',
    packageName: 'com.instagram.android',
    nativeScheme: 'instagram://',
    defaultButtons: ['Share', 'Post', 'Next', 'Send'],
    requiresCheckoutStop: false,
    sampleCommand: 'Instagram open karke reel caption ready karo',
    buildNativeUri: () => 'instagram://app',
    buildDeepLink: () => 'https://www.instagram.com/',
  },
  {
    name: 'WhatsApp',
    category: 'Entertainment & Social',
    tagline: 'Messaging & chat automation',
    packageName: 'com.whatsapp',
    nativeScheme: 'whatsapp://send',
    defaultButtons: ['Send', 'send'],
    requiresCheckoutStop: false,
    sampleCommand: 'WhatsApp par Rahul ko "Meeting 5 PM hai" message bhejo',
    buildNativeUri: (p, target) => {
      const phone = extractPhoneDigits(target);
      const text = encodeURIComponent(p);
      return phone
        ? `whatsapp://send?phone=${phone}&text=${text}`
        : `whatsapp://send?text=${text}`;
    },
    buildDeepLink: (p, target) => {
      const phone = extractPhoneDigits(target);
      const encoded = encodeURIComponent(p);
      return phone
        ? `https://wa.me/${phone}?text=${encoded}`
        : `https://wa.me/?text=${encoded}`;
    },
  },
  {
    name: 'Telegram',
    category: 'Entertainment & Social',
    tagline: 'Cloud messaging & channels',
    packageName: 'org.telegram.messenger',
    nativeScheme: 'tg://',
    defaultButtons: ['Send', 'Search'],
    requiresCheckoutStop: false,
    sampleCommand: 'Telegram par project group open karo',
    buildNativeUri: (p) => `tg://msg?text=${q(p)}`,
    buildDeepLink: (p) => `https://t.me/share/url?text=${q(p)}`,
  },
  {
    name: 'Spotify',
    category: 'Entertainment & Social',
    tagline: 'Music & podcast playback',
    packageName: 'com.spotify.music',
    nativeScheme: 'spotify:',
    defaultButtons: ['Play', 'Search'],
    requiresCheckoutStop: false,
    sampleCommand: 'Spotify par Arijit Singh songs chalao',
    buildNativeUri: (p) => `spotify:search:${encodeURIComponent((p || '').trim())}`,
    buildDeepLink: (p) => `https://open.spotify.com/search/${q(p)}`,
  },
  {
    name: 'Netflix',
    category: 'Entertainment & Social',
    tagline: 'Movies & series streaming',
    packageName: 'com.netflix.mediaclient',
    nativeScheme: 'nflx://',
    defaultButtons: ['Play', 'Search'],
    requiresCheckoutStop: false,
    sampleCommand: 'Netflix par action movies search karo',
    buildNativeUri: (p) => `nflx://www.netflix.com/search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.netflix.com/search?q=${q(p)}`,
  },
  {
    name: 'Prime Video',
    category: 'Entertainment & Social',
    tagline: 'Amazon Prime streaming',
    packageName: 'com.amazon.avod.thirdpartyclient',
    nativeScheme: 'primevideo://',
    defaultButtons: ['Watch', 'Search'],
    requiresCheckoutStop: false,
    sampleCommand: 'Prime Video par Mirzapur search karo',
    buildNativeUri: (p) => `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${q(p)}`,
    buildDeepLink: (p) => `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${q(p)}`,
  },
  {
    name: 'Disney+ Hotstar',
    category: 'Entertainment & Social',
    tagline: 'Cricket, live sports & shows',
    packageName: 'in.startv.hotstar',
    nativeScheme: 'hotstar://',
    defaultButtons: ['Watch Live', 'Search'],
    requiresCheckoutStop: false,
    sampleCommand: 'Hotstar par live cricket match open karo',
    buildNativeUri: (p) => `hotstar://search?q=${q(p)}`,
    buildDeepLink: (p) => `https://www.hotstar.com/in/explore?search_query=${q(p)}`,
  },
  {
    name: 'Truecaller',
    category: 'Entertainment & Social',
    tagline: 'Caller ID & spam lookup backup',
    packageName: 'com.truecaller',
    nativeScheme: 'truecaller://',
    defaultButtons: ['Search', 'Block'],
    requiresCheckoutStop: false,
    sampleCommand: 'Truecaller par unknown number verify karo',
    buildNativeUri: (p) => `truecaller://search/${q(p)}`,
    buildDeepLink: () => 'https://www.truecaller.com/',
  },
  {
    name: 'Facebook',
    category: 'Entertainment & Social',
    tagline: 'Social posts & marketplace',
    packageName: 'com.facebook.katana',
    nativeScheme: 'fb://',
    defaultButtons: ['Post', 'Share', 'Submit'],
    requiresCheckoutStop: false,
    sampleCommand: 'Facebook par update post karo',
    buildNativeUri: () => 'fb://feed',
    buildDeepLink: (p) => `https://www.facebook.com/sharer/sharer.php?quote=${q(p)}`,
  },
  {
    name: 'Twitter (X)',
    category: 'Entertainment & Social',
    tagline: 'Posts, threads & trending',
    packageName: 'com.twitter.android',
    nativeScheme: 'twitter://',
    defaultButtons: ['Post', 'Tweet', 'Send'],
    requiresCheckoutStop: false,
    sampleCommand: 'Twitter (X) par post publish karo',
    buildNativeUri: (p) =>
      `twitter://post?message=${encodeURIComponent((p || '').slice(0, 280))}`,
    buildDeepLink: (p) =>
      `https://twitter.com/intent/tweet?text=${encodeURIComponent((p || '').slice(0, 280))}`,
  },

  // G. Productivity, Browsers & AI Tools
  {
    name: 'Chrome',
    category: 'Productivity & AI',
    tagline: 'Browser navigation & web search',
    packageName: 'com.android.chrome',
    nativeScheme: 'googlechrome://',
    defaultButtons: ['Search', 'Go', 'Submit'],
    requiresCheckoutStop: false,
    sampleCommand: 'Chrome par aaj ka weather aur gold rate search karo',
    buildDeepLink: (p) => {
      const trimmed = (p || '').trim();
      if (/^https?:\/\//i.test(trimmed)) return trimmed;
      return `https://www.google.com/search?q=${q(trimmed)}`;
    },
  },
  {
    name: 'Gmail',
    category: 'Productivity & AI',
    tagline: 'Email reading & drafting',
    packageName: 'com.google.android.gm',
    nativeScheme: 'mailto:',
    defaultButtons: ['Compose', 'Send', 'Search'],
    requiresCheckoutStop: false,
    sampleCommand: 'Gmail par leave application draft aur open karo',
    buildNativeUri: (p, target) =>
      `mailto:${encodeURIComponent(
        target && target.includes('@') ? target : ''
      )}?body=${q(p)}`,
    buildDeepLink: (p, target) =>
      `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
        target && target.includes('@') ? target : ''
      )}&body=${q(p)}`,
  },
  {
    name: 'Google Maps',
    category: 'Productivity & AI',
    tagline: 'Turn-by-turn navigation & places',
    packageName: 'com.google.android.apps.maps',
    nativeScheme: 'geo:',
    defaultButtons: ['Directions', 'Start'],
    requiresCheckoutStop: false,
    sampleCommand: 'Google Maps par nearest petrol pump ka rasta dikhao',
    buildNativeUri: (p) => `geo:0,0?q=${q(p)}`,
    buildDeepLink: (p) =>
      `https://www.google.com/maps/search/?api=1&query=${q(p)}`,
  },
  {
    name: 'Google Calendar',
    category: 'Productivity & AI',
    tagline: 'Event & meeting scheduling',
    packageName: 'com.google.android.calendar',
    nativeScheme: 'content://com.android.calendar',
    defaultButtons: ['Save', 'Add event'],
    requiresCheckoutStop: false,
    sampleCommand: 'Google Calendar par kal 11 AM client meeting add karo',
    buildDeepLink: (p) =>
      `https://calendar.google.com/calendar/r/eventedit?text=${q(p)}`,
  },
  {
    name: 'ChatGPT',
    category: 'Productivity & AI',
    tagline: 'External AI prompt handoff',
    packageName: 'com.openai.chatgpt',
    nativeScheme: 'chatgpt://',
    defaultButtons: ['Send', 'Submit', 'Ask'],
    requiresCheckoutStop: false,
    sampleCommand: 'ChatGPT se startup pitch script likhwao',
    buildNativeUri: (p) => `https://chatgpt.com/?q=${q(p)}`,
    buildDeepLink: (p) => `https://chatgpt.com/?q=${q(p)}`,
  },
  {
    name: 'Gemini',
    category: 'Productivity & AI',
    tagline: 'Google Gemini cross-AI task',
    packageName: 'com.google.android.apps.bard',
    nativeScheme: 'googleapp://',
    defaultButtons: ['Send', 'Submit', 'Ask'],
    requiresCheckoutStop: false,
    sampleCommand: 'Gemini par marketing ideas generate karo',
    buildNativeUri: (p) => `https://gemini.google.com/app?q=${q(p)}`,
    buildDeepLink: (p) => `https://gemini.google.com/app?q=${q(p)}`,
  },
  {
    name: 'Lovable',
    category: 'Productivity & AI',
    tagline: 'Live full-stack app generation',
    packageName: 'com.android.chrome',
    nativeScheme: 'https://lovable.dev/',
    defaultButtons: ['Build', 'Generate', 'Send', 'Submit', 'Create'],
    requiresCheckoutStop: false,
    sampleCommand: 'Mere liye Lovable se ek expense tracker app generate karo',
    buildDeepLink: (p) =>
      `https://lovable.dev/?autosubmit=true#prompt=${encodeURIComponent(p)}`,
  },
];

export const UNIVERSAL_APP_REGISTRY: AppRegistryEntry[] = RAW_APP_REGISTRY.map(
  (entry) => ({
    ...entry,
    requiresExternalApiKey: false,
    executionStrategy: 'accessibility_plus_intent',
  })
);

export const APP_BY_NAME: Record<TargetApp, AppRegistryEntry> =
  UNIVERSAL_APP_REGISTRY.reduce((acc, item) => {
    acc[item.name] = item;
    return acc;
  }, {} as Record<TargetApp, AppRegistryEntry>);

export function buildAndroidIntentUrl(
  nativeUri: string,
  packageName: string,
  webFallbackUrl: string
): string {
  const schemeMatch = nativeUri.match(/^([a-zA-Z0-9+.-]+):(.*)$/);
  if (!schemeMatch) return webFallbackUrl;
  const scheme = schemeMatch[1];
  const rest = (schemeMatch[2] || '').replace(/^\/\//, '');
  const fallback = encodeURIComponent(webFallbackUrl);
  const pkgSegment = packageName ? `package=${packageName};` : '';
  return `intent://${rest}#Intent;scheme=${scheme};${pkgSegment}S.browser_fallback_url=${fallback};end`;
}

export function resolveAppDispatchTargets(
  appName: TargetApp,
  payload: string,
  target?: string
): {
  nativeUri: string;
  webUrl: string;
  androidIntentUrl: string;
  packageName: string;
  requiresExternalApiKey: false;
} {
  const entry = APP_BY_NAME[appName] || APP_BY_NAME.Chrome;
  const webUrl = entry.buildDeepLink(payload, target);
  const nativeUri = entry.buildNativeUri
    ? entry.buildNativeUri(payload, target)
    : webUrl;
  const isCustomScheme =
    !nativeUri.startsWith('http://') && !nativeUri.startsWith('https://');
  const androidIntentUrl = isCustomScheme
    ? buildAndroidIntentUrl(nativeUri, entry.packageName, webUrl)
    : webUrl;

  return {
    nativeUri,
    webUrl,
    androidIntentUrl,
    packageName: entry.packageName,
    requiresExternalApiKey: false,
  };
}

export function buildDefaultEnabledApps(): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const name of ALL_TARGET_APPS) {
    map[name] = true;
  }
  return map;
}

export function normalizeAppName(raw: string): TargetApp {
  const exact = ALL_TARGET_APPS.find(
    (name) => name.toLowerCase() === raw.trim().toLowerCase()
  );
  if (exact) return exact;

  const lower = raw.trim().toLowerCase();
  if (lower.includes('gpay') || lower.includes('google pay')) return 'Google Pay (GPay)';
  if (lower.includes('instamart')) return 'Instamart (Swiggy)';
  if (lower.includes('flipkart minutes') || lower.includes('flipkart quick')) return 'Flipkart Minutes';
  if (lower.includes('porter') || lower.includes('dunzo')) return 'Porter / Dunzo';
  if (lower.includes('irctc')) return 'IRCTC Rail Connect';
  if (lower.includes('hotstar')) return 'Disney+ Hotstar';
  if (lower.includes('prime')) return 'Prime Video';
  if (lower.includes('twitter') || lower === 'x') return 'Twitter (X)';
  if (lower.includes('lovable') || lower.includes('lovebel')) return 'Lovable';
  if (lower.includes('domino')) return "Domino's Pizza";
  if (lower.includes('mcdonald')) return "McDonald's";
  if (lower.includes('bhim')) return 'BHIM UPI';
  if (lower.includes('maps')) return 'Google Maps';
  if (lower.includes('calendar')) return 'Google Calendar';

  const partial = ALL_TARGET_APPS.find((name) =>
    name.toLowerCase().includes(lower)
  );
  return partial ?? 'Chrome';
}
