import { ProjectContextView } from "./_components/ProjectContextView";

/* Route: /repos/:repoId/context (Project Context Folder, N6). Thin route entry —
   the document list + preview live under ./_components. */
export default function ProjectContextPage() {
  return <ProjectContextView />;
}
