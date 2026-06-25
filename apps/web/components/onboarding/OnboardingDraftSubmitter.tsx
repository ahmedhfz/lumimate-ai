"use client";

import { useEffect, useRef } from "react";
import {
  clearOnboardingDraft,
  readOnboardingDraft,
  writeFirstTaskSuggestion,
} from "@/lib/onboarding/draft";

type CompleteOnboardingResponse = {
  result?: {
    ok?: boolean;
  };
  error?: string;
};

export function OnboardingDraftSubmitter() {
  const didRun = useRef(false);

  useEffect(() => {
    if (didRun.current) return;
    didRun.current = true;

    const draft = readOnboardingDraft();
    if (!draft) return;

    const submitDraft = async () => {
      try {
        const response = await fetch("/api/onboarding/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draft }),
        });
        const data = (await response.json().catch(() => ({}))) as CompleteOnboardingResponse;

        if (!response.ok || data.result?.ok !== true) {
          if (response.status === 400 || response.status === 410) {
            clearOnboardingDraft();
          }
          return;
        }

        writeFirstTaskSuggestion(draft.preview.firstTaskSuggestion);
        clearOnboardingDraft();
        window.dispatchEvent(new Event("gorev-takip:profile-changed"));

        await fetch("/api/product-events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventType: "onboarding_draft_submitted",
            metadata: { schemaVersion: draft.schemaVersion },
          }),
        }).catch(() => undefined);
      } catch {
        // Dashboard kullanımı draft submit hatasına bağlı bloklanmaz.
      }
    };

    void submitDraft();
  }, []);

  return null;
}
