import type { LanguageCode } from "./types";

/**
 * Exact-match translations for common system toast messages across modules
 * so notifications automatically display in the selected language without
 * altering existing Firestore or business logic handlers.
 */
const PHRASE_MAP: Record<string, { te: string; hi: string }> = {
  "Added to cart": { te: "కార్ట్‌లో చేర్చబడింది", hi: "कार्ट में जोड़ा गया" },
  "Removed from cart": { te: "కార్ట్ నుండి తీసివేయబడింది", hi: "कार्ट से हटाया गया" },
  "Saved to wishlist": { te: "సేవ్ చేసిన వాటిలో చేర్చబడింది", hi: "सहेजे गए में जोड़ा गया" },
  "Removed from wishlist": { te: "సేవ్ చేసిన వాటి నుండి తీసివేయబడింది", hi: "सहेजे गए से हटाया गया" },
  "Order placed successfully!": { te: "ఆర్డర్ విజయవంతంగా పూర్తయింది!", hi: "ऑर्डर सफलतापूर्वक हो गया!" },
  "Payment Successful": { te: "చెల్లింపు విజయవంతమైంది", hi: "भुगतान सफल हुआ" },
  "Please sign in to access VillageMart": {
    te: "విలేజ్ మార్ట్ ఉపయోగించడానికి దయచేసి సైన్ ఇన్ చేయండి",
    hi: "विलेज मार्ट का उपयोग करने के लिए कृपया साइन इन करें",
  },
  "Password reset link sent to your email.": {
    te: "పాస్‌వర్డ్ రీసెట్ లింక్ మీ ఇమెయిల్‌కు పంపబడింది.",
    hi: "पासवर्ड रीसेट लिंक आपके ईमेल पर भेज दिया गया है।",
  },
  "Welcome back!": { te: "మళ్ళీ స్వాగతం!", hi: "फिर से स्वागत है!" },
  "Account created. Welcome to VillageMart!": {
    te: "ఖాతా సృష్టించబడింది. విలేజ్ మార్ట్‌కు స్వాగతం!",
    hi: "खाता बन गया। विलेज मार्ट में आपका स्वागत है!",
  },
  "Shopkeeper account created. Welcome to VillageMart!": {
    te: "దుకాణదారు ఖాతా సృష్టించబడింది. విలేజ్ మార్ట్‌కు స్వాగతం!",
    hi: "दुकानदार खाता बन गया। विलेज मार्ट में आपका स्वागत है!",
  },
  "Profile updated successfully!": {
    te: "ప్రొఫైల్ విజయవంతంగా అప్‌డేట్ చేయబడింది!",
    hi: "प्रोफ़ाइल सफलतापूर्वक अपडेट हुई!",
  },
  "Shop profile updated successfully!": {
    te: "దుకాణ ప్రొఫైల్ విజయవంతంగా అప్‌డేట్ చేయబడింది!",
    hi: "दुकान प्रोफ़ाइल सफलतापूर्वक अपडेट हुई!",
  },
  "Product added successfully!": {
    te: "ఉత్పత్తి విజయవంతంగా జోడించబడింది!",
    hi: "उत्पाद सफलतापूर्वक जोड़ा गया!",
  },
  "Product updated successfully!": {
    te: "ఉత్పత్తి విజయవంతంగా అప్‌డేట్ చేయబడింది!",
    hi: "उत्पाद सफलतापूर्वक अपडेट हुआ!",
  },
  "Product deleted": { te: "ఉత్పత్తి తొలగించబడింది", hi: "उत्पाद हटा दिया गया" },
  "Order status updated": { te: "ఆర్డర్ స్థితి అప్‌డేట్ చేయబడింది", hi: "ऑर्डर की स्थिति अपडेट हुई" },
  "Missing or insufficient permissions.": {
    te: "అనుమతులు సరిపోలడం లేదు.",
    hi: "अनुमति पर्याप्त नहीं है।",
  },
  "UPI ID copied!": { te: "UPI ID కాపీ చేయబడింది!", hi: "UPI ID कॉपी हो गई!" },
  "Copied to clipboard": { te: "క్లిప్‌బోర్డ్‌లో కాపీ చేయబడింది", hi: "क्लिपबोर्ड पर कॉपी हो गया" },
  "Cart cleared": { te: "కార్ట్ క్లియర్ చేయబడింది", hi: "कार्ट साफ़ किया गया" },
  "Signed in with Google!": { te: "Google తో సైన్ ఇన్ అయింది!", hi: "Google से साइन इन हो गया!" },
  "Payment proof submitted!": {
    te: "చెల్లింపు ఆధారం సమర్పించబడింది!",
    hi: "भुगतान प्रमाण जमा किया गया!",
  },
  "Payment verified": { te: "చెల్లింపు ధృవీకరించబడింది", hi: "भुगतान सत्यापित हुआ" },
  "Payment rejected": { te: "చెల్లింపు తిరస్కరించబడింది", hi: "भुगतान अस्वीकृत हुआ" },
  "Katha record created": { te: "ఖాతా రికార్డు సృష్టించబడింది", hi: "खाता रिकॉर्ड बन गया" },
  "Thanks for subscribing!": {
    te: "సబ్‌స్క్రైబ్ చేసినందుకు ధన్యవాదాలు!",
    hi: "सदस्यता लेने के लिए धन्यवाद!",
  },
};

export function translatePhraseText(text: string, lang: LanguageCode): string {
  if (lang === "en" || !text) return text;
  const trimmed = text.trim();
  const match = PHRASE_MAP[trimmed];
  if (match) return match[lang];
  return text;
}
