import {
  aiToneOptions,
  buildOnboardingPreview,
  mainStruggleOptions,
  motivationDriverOptions,
  onboardingLabels,
  onboardingSteps,
  planningStyleOptions,
  proactivityLevelOptions,
  supportStyleOptions,
  NUTRITION_ACTIVITY_LEVELS,
  type AiTone,
  type MotivationDriver,
  type NutritionGoal,
  type OnboardingAnswers,
  type PlanningStyle,
  type ProactivityLevel,
  type SupportStyle,
} from "@lumimate/shared";
import { ACTIVITY_LABELS } from "@/lib/features/nutrition/labels";
import type { IntroPage } from "./intro-state";

// Tam ekran onboarding akışlarının adımları ve metinleri. Soru ve seçenek etiketleri packages/shared/src/onboarding.ts'ten,
// açıklama ve özet cümleleri aynı dosyadaki (dışa açılmamış) metinlerle birebir aynıdır; prototip P2 obDefs/prefDefs/obSummary.

export type PreferenceKey = keyof OnboardingAnswers;
export type ChoiceKey = PreferenceKey | "goal" | "activity";
export type FlowKey = "welcome" | IntroPage | "edit";

export type IntroStep =
  | { kind: "hello" }
  | { kind: "sex" }
  | { kind: "bday" }
  | { kind: "height" }
  | { kind: "weight" }
  | { kind: "choice"; key: ChoiceKey };

export type IntroEnd = "meet" | "summary" | "result" | null;

export type ChoiceOption = { value: string; label: string; description?: string };
export type ChoiceDef = { question: string; sub?: string; options: ChoiceOption[] };

export const FLOW_LABELS: Record<FlowKey, string> = {
  welcome: "Tanışalım",
  today: "Bugün",
  plan: "Plan",
  assistant: "Asistan",
  nutrition: "Beslenme",
  progress: "İlerleme",
  edit: "Profil",
};

/** Ekran okuyucu için katman adı. */
export function flowAriaLabel(key: FlowKey) {
  if (key === "welcome") return "Tanışma";
  if (key === "edit") return "Profil bilgisi";
  return `${FLOW_LABELS[key]} tanıtımı`;
}

const aiToneDescriptions: Record<AiTone, string> = {
  friend: "Daha doğal ve yakın bir dille konuşan",
  life_coach: "Hedefi ve davranışı birlikte netleştiren",
  calm_supporter: "Baskıyı azaltıp sakin ilerleten",
  direct_assistant: "Kısa, net ve aksiyon odaklı kalan",
};

const planningDescriptions: Record<PlanningStyle, string> = {
  next_step: "Önce tek sonraki adımı çıkarır",
  top_three: "Günü en fazla üç önceliğe indirir",
  time_blocks: "İşleri zaman bloklarına böler",
  flexible_list: "Planı esnek bir liste olarak tutar",
};

function questionOf(key: PreferenceKey) {
  return onboardingSteps.find((step) => step.id === key)?.question ?? "";
}

function prefOptions<K extends PreferenceKey>(
  key: K,
  options: readonly OnboardingAnswers[K][],
  descriptions?: Record<OnboardingAnswers[K], string>,
): ChoiceOption[] {
  const labels = onboardingLabels[key] as Record<OnboardingAnswers[K], string>;
  return options.map((value) => ({ value, label: labels[value], description: descriptions?.[value] }));
}

const GOAL_OPTIONS: { value: NutritionGoal; label: string; description: string }[] = [
  { value: "lose", label: "Kilo ver", description: "Günde yaklaşık 500 kcal açıkla" },
  { value: "maintain", label: "Kilomu koru", description: "İhtiyacın kadar kalori" },
  { value: "gain", label: "Kilo al", description: "Günde yaklaşık 300 kcal fazlayla" },
];

export const CHOICES: Record<ChoiceKey, ChoiceDef> = {
  aiTone: { question: questionOf("aiTone"), options: prefOptions("aiTone", aiToneOptions, aiToneDescriptions) },
  mainStruggle: { question: questionOf("mainStruggle"), options: prefOptions("mainStruggle", mainStruggleOptions) },
  planningStyle: {
    question: questionOf("planningStyle"),
    options: prefOptions("planningStyle", planningStyleOptions, planningDescriptions),
  },
  motivationDriver: { question: questionOf("motivationDriver"), options: prefOptions("motivationDriver", motivationDriverOptions) },
  proactivityLevel: { question: questionOf("proactivityLevel"), options: prefOptions("proactivityLevel", proactivityLevelOptions) },
  supportStyle: { question: questionOf("supportStyle"), options: prefOptions("supportStyle", supportStyleOptions) },
  goal: { question: "Hedefin ne?", sub: "Kaloriyi hedefine göre ayarlarım.", options: GOAL_OPTIONS },
  activity: {
    question: "Ne kadar hareketlisin?",
    sub: "Günlük enerji ihtiyacını buna göre hesaplarım.",
    options: NUTRITION_ACTIVITY_LEVELS.map((value) => ({
      value,
      label: ACTIVITY_LABELS[value].label,
      description: ACTIVITY_LABELS[value].description,
    })),
  },
};

export function isPreferenceKey(key: ChoiceKey): key is PreferenceKey {
  return key !== "goal" && key !== "activity";
}

/**
 * Akışın adımları. Asistan tanıtımındaki bellek sorusu uygulanmaz (backend'de "belleği kullan" anahtarı yok; SPEC §8).
 * Beslenme, tanışmada atlanan cinsiyet ve doğum gününü de sorar; liste akış başında dondurulur.
 */
export function flowSteps(
  key: FlowKey,
  options: { needSex?: boolean; needBirthDate?: boolean; editField?: "sex" | "birthDate" } = {},
): { steps: IntroStep[]; end: IntroEnd } {
  switch (key) {
    case "welcome":
      return { steps: [{ kind: "hello" }, { kind: "sex" }, { kind: "bday" }], end: "meet" };
    case "today":
      return {
        steps: [
          { kind: "choice", key: "mainStruggle" },
          { kind: "choice", key: "supportStyle" },
        ],
        end: "summary",
      };
    case "plan":
      return { steps: [{ kind: "choice", key: "planningStyle" }], end: "summary" };
    case "assistant":
      return {
        steps: [
          { kind: "choice", key: "aiTone" },
          { kind: "choice", key: "proactivityLevel" },
        ],
        end: "summary",
      };
    case "progress":
      return { steps: [{ kind: "choice", key: "motivationDriver" }], end: "summary" };
    case "nutrition": {
      const known: IntroStep[] = [];
      if (options.needSex) known.push({ kind: "sex" });
      if (options.needBirthDate) known.push({ kind: "bday" });
      return {
        steps: [
          ...known,
          { kind: "height" },
          { kind: "weight" },
          { kind: "choice", key: "goal" },
          { kind: "choice", key: "activity" },
        ],
        end: "result",
      };
    }
    case "edit":
      return { steps: [{ kind: options.editField === "birthDate" ? "bday" : "sex" }], end: null };
  }
}

/**
 * Ana zorlanmaya göre ilk küçük adım önerisi (Bugün tanıtımı özeti ve Bugün'deki "İlk küçük adım" kartı). Metin
 * packages/shared'teki onboarding önizlemesinden gelir (eski akışın taslakla yazdığı öneriyle aynı kaynak).
 */
export function firstTaskSuggestion(prefs: OnboardingAnswers) {
  return buildOnboardingPreview(prefs).firstTaskSuggestion;
}

const supportPhrases: Record<SupportStyle, string> = {
  shrink_scope: "kapsamı küçülteceğim",
  pick_priority: "önce tek önceliği birlikte seçeceğiz",
  starter_step: "sana bir başlatıcı adım vereceğim",
  simplify_plan: "planı sadeleştireceğim",
};

const planPhrases: Record<PlanningStyle, string> = {
  next_step: "önce tek sonraki adımı çıkarırım",
  top_three: "günü en fazla üç önceliğe indiririm",
  time_blocks: "işleri zaman bloklarına bölerim",
  flexible_list: "planı esnek bir liste olarak tutarım",
};

const proactivityPhrases: Record<ProactivityLevel, string> = {
  on_demand: "Yalnız sen sorduğunda öneri getirir",
  balanced: "Önerileri dengeli sıklıkta getirir",
  active: "Fırsat gördükçe öneri getirir",
};

const motivationPhrases: Record<MotivationDriver, string> = {
  clarity: "İlerlemeni net hedefler ve kısa özetlerle göstereceğim.",
  small_progress: "Her küçük adımı görünür kılacağım; seri ve XP bunun için.",
  gentle_reminder: "Seni nazik hatırlatmalarla yolda tutacağım.",
  accountability: "Haftalık raporla ilerlemeni birlikte takip edeceğiz.",
};

/** Tanıtım sonu özeti ("Her şey hazır"); kaydedilen tercihlerle. */
export function introSummary(page: Exclude<IntroPage, "nutrition">, prefs: OnboardingAnswers) {
  switch (page) {
    case "today":
      return `İlk önerim: ${firstTaskSuggestion(prefs)}. Zor günlerde ${supportPhrases[prefs.supportStyle]}.`;
    case "plan":
      return `Planını kurarken ${planPhrases[prefs.planningStyle]}.`;
    case "assistant":
      return `LumiMate AI ${aiToneDescriptions[prefs.aiTone].toLocaleLowerCase("tr-TR")} bir asistan gibi davranır. ${proactivityPhrases[prefs.proactivityLevel]}.`;
    case "progress":
      return motivationPhrases[prefs.motivationDriver];
  }
}

/** Ton seçiminde "Örnek cevap": tonu göstermek için sabit örnek cümle (kullanıcı verisi değil). Ayarlar'daki ton paneli de kullanabilir. */
export const AI_TONE_SAMPLES: Record<AiTone, string> = {
  friend: "Selam! Bugün raporla başlayalım mı? Bitince kısa bir kahve molası hak ettin.",
  life_coach: "Bugünün hedefi net: rapor. 25 dakikalık bir blokla başla, sonra ilerlemeni birlikte değerlendirelim.",
  calm_supporter: "Acele yok. Rapora küçük bir adımla başlayalım; gerisini sonra birlikte düşünürüz.",
  direct_assistant: "Sıradaki iş: rapor taslağı, 11:30. 60 dakika ayır, bildirimleri kapat.",
};

export const STEP_TITLES = {
  sex: "Cinsiyetin ne?",
  bday: "Doğum günün ne zaman?",
  height: "Boyun kaç?",
  weight: "Kilon kaç?",
  summary: "Her şey hazır",
  result: "Günlük hedeflerin",
  meet: "Tanıştığımıza memnun oldum",
} as const;

export const STEP_SUBS = {
  hello: "Seni tanımak için iki kısa soru soracağım. Sonra her sayfada, o sayfayla ilgili 1–3 soru gelecek.",
  sex: "Beslenme hedeflerini doğru hesaplamak için soruyorum.",
  bday: "Yaşını hesaplamak için soruyorum.",
  height: "Boyuna göre günlük enerji ihtiyacını hesaplarım.",
  weight: "100 gramlık adımlarla ayarlayabilirsin.",
  resultView: "Bilgilerine göre hesapladım. Onayla ya da elle düzenle.",
  resultEdit: "Değerleri elle ayarla; kaydedince Beslenme hedeflerin güncellenir.",
} as const;

/**
 * "Tanıştığımıza memnun oldum" alt metni. Kutlamadan hiç bahsedilmez (SPEC §5, sürpriz): doğum günü bugün olsa da
 * kutlamayı Bugün'deki doğum günü kartı yapar.
 */
export function meetSubtitle(firstName: string, age: number | null) {
  const lead =
    age === null
      ? firstName
        ? `${firstName}, seni sayfa sayfa tanımaya devam edeceğim.`
        : "Seni sayfa sayfa tanımaya devam edeceğim."
      : `${firstName ? `${firstName}, ` : ""}${age} yaşındasın.`;
  return `${lead} Şimdi Bugün’den başlayalım.`;
}
