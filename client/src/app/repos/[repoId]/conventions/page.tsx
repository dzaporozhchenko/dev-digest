import { ConventionsView } from "./_components/ConventionsView";

/* Route: /repos/:repoId/conventions (Conventions extractor). Thin route entry —
   the list, cards and the create-skill modal are colocated under ./_components. */
export default function ConventionsPage() {
  return <ConventionsView />;
}
