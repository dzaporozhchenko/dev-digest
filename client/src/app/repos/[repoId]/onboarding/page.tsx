import { OnboardingTourView } from "./_components/OnboardingTourView";

/* Route: /repos/:repoId/onboarding (Onboarding Tour). Thin route entry —
   the header, banners, TOC and five section cards are colocated under ./_components. */
export default function OnboardingPage() {
  return <OnboardingTourView />;
}
