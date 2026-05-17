// Sabit demo tarih etiketi: dashboard üst barında ve login önizlemesinde kullanılır.
export const dateLabel = "22 Mayıs 2025, Perşembe";

// Bugün sayfasındaki demo görev listesi.
export const todayTasks = [
  {
    title: "E-posta yanıtla",
    time: "10:00 - 10:30",
    accent: "blue",
    icon: "mail",
  },
  {
    title: "Proje çalışması",
    time: "10:30 - 12:30",
    accent: "green",
    icon: "chart",
  },
  {
    title: "Kısa mola",
    time: "15:30 - 15:45",
    accent: "purple",
    icon: "book",
  },
];

// Gün arkadaşım ekranında önerilen kısa plan adımları.
export const miniPlan = [
  "E-postaları 10 dk kontrol et",
  "Proje dosyasını aç",
  "Kısa yürüyüş yap",
];

// Plan sayfasındaki günlük zaman blokları.
export const planBlocks = [
  {
    title: "Odak Zamanı",
    time: "08:00 - 10:00",
    description: "Derin çalışma ve proje ilerletme.",
    accent: "purple",
  },
  {
    title: "E-posta",
    time: "10:30 - 11:00",
    description: "Gelen kutusunu sadeleştir.",
    accent: "blue",
  },
  {
    title: "Proje Çalışması",
    time: "11:30 - 12:30",
    description: "Öncelikli işi ilerlet.",
    accent: "green",
  },
  {
    title: "Spor",
    time: "17:00 - 18:00",
    description: "Enerjini yenile.",
    accent: "orange",
  },
  {
    title: "Kişisel Toparlanma",
    time: "20:00 - 20:30",
    description: "Günü sakince kapat.",
    accent: "pink",
  },
];

// Haftalık şerit için demo gün ve blok sayıları.
export const weekStrip = [
  { day: "Pzt", date: "19 May", blocks: 3 },
  { day: "Sal", date: "20 May", blocks: 4 },
  { day: "Çar", date: "21 May", blocks: 3 },
  { day: "Per", date: "22 May", blocks: 4, active: true },
  { day: "Cum", date: "23 May", blocks: 3 },
  { day: "Cmt", date: "24 May", blocks: 2 },
  { day: "Paz", date: "25 May", blocks: 2 },
];

// Streak takvimindeki son 14 gün durumu.
export const streakDays = [
  "Per 9 May",
  "Cum 10 May",
  "Cmt 11 May",
  "Paz 12 May",
  "Pzt 13 May",
  "Sal 14 May",
  "Çar 15 May",
  "Per 16 May",
  "Cum 17 May",
  "Cmt 18 May",
  "Paz 19 May",
  "Pzt 20 May",
  "Sal 21 May",
  "Çar 22 May",
].map((label, index) => ({
  label,
  state: index === 3 || index === 7 ? "partial" : index === 10 ? "missed" : "done",
  today: index === 13,
}));

// Alışkanlık serileri: streak sayfasındaki küçük liste.
export const habitStreaks = [
  { title: "Sabah meditasyonu", days: 12, accent: "green" },
  { title: "2L su iç", days: 9, accent: "blue" },
  { title: "30 dk egzersiz", days: 7, accent: "orange" },
  { title: "Kitap okuma", days: 5, accent: "purple" },
];

// Raporlar sayfasındaki tamamlanan görev grafiği verisi.
export const taskChartData = [
  { day: "Pzt", value: 12 },
  { day: "Sal", value: 15 },
  { day: "Çar", value: 19 },
  { day: "Per", value: 18 },
  { day: "Cum", value: 14 },
  { day: "Cmt", value: 11 },
  { day: "Paz", value: 9 },
];

// Raporlar sayfasındaki XP alan grafiği verisi.
export const xpChartData = [
  { day: "Pzt", value: 650 },
  { day: "Sal", value: 980 },
  { day: "Çar", value: 1420 },
  { day: "Per", value: 1260 },
  { day: "Cum", value: 1100 },
  { day: "Cmt", value: 870 },
  { day: "Paz", value: 650 },
];

// Öneriler sayfasındaki uygulanabilir demo öneriler.
export const suggestions = [
  {
    title: "Streak'ini Koru",
    description:
      "7 günlük serin var! Devam ederek motivasyonunu katlayabilirsin.",
    checks: [
      "Bugün en az 1 görevi tamamla",
      "Küçük adımlar serini güçlendirir",
    ],
    accent: "purple",
  },
  {
    title: "Sabah Saatlerini Kullan",
    description:
      "Verilerin, sabah saatlerinde daha verimli olduğunu gösteriyor.",
    checks: [
      "10:00'a kadar odak gerektiren işlere odaklan",
      "Sabah blokları en iyi üretkenliğini getirir",
    ],
    accent: "green",
  },
  {
    title: "Spor Rutinini Planla",
    description: "Düzenli hareket, odak ve enerji seviyeni yükseltir.",
    checks: [
      "Haftada en az 3 kez spor planla",
      "17:00-18:00 arası sana uygun görünüyor",
    ],
    accent: "orange",
  },
];
