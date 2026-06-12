// Görsel asset yolları: componentlerin public klasöründeki dosyalara erişimi.
export const assets = {
  logoFull: "/assets/logo-full.svg",
  robot: "/assets/robot.svg",
  robotSmall: "/assets/robot-small.svg",
  streakFlame: "/assets/streak-flame.svg",
  calendarCheck: "/assets/calendar-check.svg",
  rank: (rank: number) => `/assets/rank/rank-${rank}.svg`,
};
