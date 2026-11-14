"use client";

import { CalendarConnection } from "./CalendarConnectionSection";
import { PersonalApiRow } from "./PersonalApiRow";
import { SettingsSection } from "./settings-ui";
import type { CalendarConnectionApi } from "./use-calendar-connection";
import type { PersonalApiKeysApi } from "./use-personal-api-keys";
import type { WeatherLocationApi } from "./use-weather-location";
import { WeatherLocationRow } from "./WeatherLocationRow";

// Ayarlar → AI → Bağlantılar: Google Takvim (yalnız özellik açıkken), hava durumu şehri ve ana ekran kısayollarının
// kişisel API anahtarları (PersonalApiRow). Hava durumu ve kısayol satırları her ortamda olduğu için bölüm hep görünür.

export function ConnectionsSection({
  calendar,
  weather,
  personalApi,
  delay = 0,
}: {
  calendar: CalendarConnectionApi;
  weather: WeatherLocationApi;
  personalApi: PersonalApiKeysApi;
  delay?: number;
}) {
  return (
    <SettingsSection id="settings-ai-connections" title="Bağlantılar" delay={delay}>
      <CalendarConnection calendar={calendar} />
      <WeatherLocationRow weather={weather} />
      <PersonalApiRow api={personalApi} />
    </SettingsSection>
  );
}
