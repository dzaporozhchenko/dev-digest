import { AgentEval } from "./_components/AgentEval";

/* Route: /eval/[agentId]. Thin route entry — the view is colocated under _components/AgentEval. */
export default async function AgentEvalPage({ params }: { params: Promise<{ agentId: string }> }) {
  const { agentId } = await params;
  return <AgentEval agentId={agentId} />;
}
