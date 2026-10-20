"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildOnboardingPreview,
  onboardingLabels,
  onboardingSteps,
  validateOnboardingAnswers,
  type OnboardingAnswers,
} from "@lumimate/shared";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { readOnboardingDraft, writeOnboardingDraft } from "@/lib/onboarding/draft";

type AnswerKey = keyof OnboardingAnswers;

const emptyAnswers: Partial<OnboardingAnswers> = {};

export function OnboardingClient() {
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Partial<OnboardingAnswers>>(emptyAnswers);
  const [restoreMessage, setRestoreMessage] = useState("");
  const stepHeaderRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const shownStepRef = useRef(stepIndex);
  const revealPreviewRef = useRef(false);

  useEffect(() => {
    const draft = readOnboardingDraft();
    if (!draft) return;

    setAnswers(draft.answers);
    setRestoreMessage("Kayitli onboarding taslagi geri yuklendi.");
  }, []);

  const validation = useMemo(() => validateOnboardingAnswers(answers), [answers]);
  const preview = validation.ok ? buildOnboardingPreview(validation.answers) : null;
  const activeStep = onboardingSteps[stepIndex];
  const activeAnswer = activeStep ? answers[activeStep.id] : undefined;
  const isLastStep = stepIndex === onboardingSteps.length - 1;

  useEffect(() => {
    if (validation.ok) {
      writeOnboardingDraft(validation.answers);
    }
  }, [validation]);

  // Adım değişince yeni soru ekranın üstünde kaldıysa adım kartını görünür alana getirir.
  useEffect(() => {
    if (shownStepRef.current === stepIndex) return;
    shownStepRef.current = stepIndex;

    const header = stepHeaderRef.current;
    if (!header || header.getBoundingClientRect().top >= 0) return;
    header.scrollIntoView({ block: "start" });
  }, [stepIndex]);

  // Mobilde son seçimden sonra fold altındaki preview ve hesap CTA'sı görünür alana gelir.
  useEffect(() => {
    if (!revealPreviewRef.current) return;
    revealPreviewRef.current = false;

    const previewElement = previewRef.current;
    if (!previewElement || !window.matchMedia("(max-width: 1023px)").matches) return;
    previewElement.scrollIntoView({ block: "nearest" });
  }, [validation]);

  const selectAnswer = (key: AnswerKey, value: string) => {
    setRestoreMessage("");
    revealPreviewRef.current = isLastStep;
    setAnswers((current) => ({ ...current, [key]: value }));
  };

  const goNext = () => {
    if (!activeAnswer) return;
    setStepIndex((current) => Math.min(current + 1, onboardingSteps.length - 1));
  };

  const goBack = () => {
    setStepIndex((current) => Math.max(current - 1, 0));
  };

  return (
    <main className="min-h-screen bg-bg px-4 py-5 text-ink sm:px-6">
      <section className="mx-auto grid min-h-[calc(100vh-40px)] w-full max-w-5xl content-center gap-5">
        <div>
          <Link href="/" className="-my-3 inline-block py-3 text-sm font-bold text-primary">
            LumiMate AI
          </Link>
          <h1 className="mt-3 text-[34px] font-semibold leading-tight sm:text-[46px]">AI tercihlerini ayarla</h1>
          <p className="mt-3 max-w-2xl text-sm font-medium leading-6 text-muted">
            Bu akista cevaplar sadece taslak olarak tarayicinda tutulur. Hesap olusturduktan sonra tercihe
            donusturulur; raw cevaplar AI prompt&apos;una gonderilmez.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="p-4 sm:p-5" padding="none">
            <div ref={stepHeaderRef} className="mb-4 flex scroll-mt-4 items-center justify-between gap-3 sm:scroll-mt-5">
              <p className="text-sm font-bold text-primary">
                Adim {stepIndex + 1}/{onboardingSteps.length}
              </p>
              {restoreMessage ? <p className="text-xs font-semibold text-muted">{restoreMessage}</p> : null}
            </div>

            {activeStep ? (
              <div>
                <h2 className="text-2xl font-semibold text-ink">{activeStep.question}</h2>
                <div className="mt-5 grid gap-3" data-testid={`onboarding-step-${activeStep.id}`}>
                  {activeStep.options.map((option) => {
                    const active = activeAnswer === option;

                    return (
                      <button
                        key={option}
                        type="button"
                        data-testid={`onboarding-option-${activeStep.id}-${option}`}
                        onClick={() => selectAnswer(activeStep.id, option)}
                        className={`min-h-12 rounded-[16px] border px-4 text-left text-sm font-semibold transition ${
                          active
                            ? "border-primary/35 bg-lilac text-primary shadow-soft"
                            : "border-border bg-[var(--surface-card)] text-ink hover:border-primary/25 hover:text-primary"
                        }`}
                      >
                        {getOptionLabel(activeStep.id, option)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <Button variant="secondary" onClick={goBack} disabled={stepIndex === 0}>
                Geri
              </Button>
              <Button
                onClick={goNext}
                disabled={!activeAnswer || isLastStep}
                className="disabled:cursor-not-allowed disabled:opacity-50"
              >
                Devam
              </Button>
            </div>
          </Card>

          <Card className="p-4 sm:p-5" padding="none">
            <h2 className="text-xl font-semibold text-ink">Preview</h2>
            {preview ? (
              <div ref={previewRef} className="mt-4 space-y-4" data-testid="onboarding-preview">
                <div>
                  <p className="text-sm font-bold text-primary">{preview.title}</p>
                  <ul className="mt-3 space-y-2 text-sm font-medium leading-6 text-muted">
                    {preview.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-[16px] border border-border bg-lilac/60 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Today CTA</p>
                  <p className="mt-2 text-sm font-semibold text-ink">{preview.firstTaskSuggestion}</p>
                </div>
                <div className="grid gap-2">
                  <Link
                    href="/signup?from=onboarding"
                    className="inline-flex h-11 items-center justify-center rounded-button bg-primary-soft px-4 text-sm font-semibold text-white shadow-button"
                    data-testid="onboarding-signup"
                  >
                    Hesap olustur
                  </Link>
                  <Link
                    href="/login?from=onboarding"
                    className="inline-flex h-11 items-center justify-center rounded-button border border-border bg-[var(--surface-card)] px-4 text-sm font-semibold text-ink"
                    data-testid="onboarding-login"
                  >
                    Giris yap
                  </Link>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm font-medium leading-6 text-muted">
                Preview, 6 adim tamamlandiginda deterministik olarak olusur.
              </p>
            )}
          </Card>
        </div>
      </section>
    </main>
  );
}

function getOptionLabel(key: AnswerKey, option: string) {
  switch (key) {
    case "aiTone":
      return onboardingLabels.aiTone[option as OnboardingAnswers["aiTone"]];
    case "supportStyle":
      return onboardingLabels.supportStyle[option as OnboardingAnswers["supportStyle"]];
    case "planningStyle":
      return onboardingLabels.planningStyle[option as OnboardingAnswers["planningStyle"]];
    case "motivationDriver":
      return onboardingLabels.motivationDriver[option as OnboardingAnswers["motivationDriver"]];
    case "proactivityLevel":
      return onboardingLabels.proactivityLevel[option as OnboardingAnswers["proactivityLevel"]];
    case "mainStruggle":
      return onboardingLabels.mainStruggle[option as OnboardingAnswers["mainStruggle"]];
  }
}
