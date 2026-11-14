"use client";

import { CalendarConnection } from "./CalendarConnectionSection";
import { SettingsSection } from "./settings-ui";
import type { CalendarConnectionApi } from "./use-calendar-connection";
import type { WeatherLocationApi } from "./use-weather-location";
import { WeatherLocationRow } from "./WeatherLocationRow";

// Ayarlar → AI → Bağlantılar: Google Takvim (yalnız özellik açıkken) ve hava durumu şehri. Hava durumu satırı her
// ortamda olduğu için bölüm hep görünür.

export function ConnectionsSection({
  calendar,
  weather,
  delay = 0,
}: {
  calendar: CalendarConnectionApi;
  weather: WeatherLocationApi;
  delay?: number;
}) {
  return (
    <SettingsSection id="settings-ai-connections" title="Bağlantılar" delay={delay}>
      <CalendarConnection calendar={calendar} />
      <WeatherLocationRow weather={weather} />
    </SettingsSection>
  );
}
