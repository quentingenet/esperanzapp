import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import es from "@/i18n/locales/es.json";
import fr from "@/i18n/locales/fr.json";

// Real translations (fr, es) for component tests that check what the user reads.
export async function createTestI18n() {
  const i18n = i18next.createInstance();
  await i18n.use(initReactI18next).init({
    lng: "fr",
    resources: { fr: { translation: fr }, es: { translation: es } },
    interpolation: { escapeValue: false },
  });
  return i18n;
}
