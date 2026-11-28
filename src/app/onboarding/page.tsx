import type { Metadata } from "next";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";

export const metadata: Metadata = {
  title: "Onboard your brand — Vibe Check",
  description: "Build a living Brand home every AI agent reads before making anything public.",
};

export default function OnboardingPage() {
  return <OnboardingFlow />;
}
