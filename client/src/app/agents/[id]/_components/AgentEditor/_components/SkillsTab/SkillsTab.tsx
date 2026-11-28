/* SkillsTab — attach workspace skills to this agent, turn each on/off for this
   agent, and order them (order = position of the skill's block in the prompt).
   Edits are a local draft; Save replaces the agent's whole ordered set. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Icon, Skeleton, Toggle } from "@devdigest/ui";
import type { Agent, SkillDetail } from "@devdigest/shared";
import { useAgentSkills, useSetAgentSkills, useSkills } from "../../../../../../../lib/hooks/skills";
import { useToast } from "../../../../../../../lib/toast";
import { SkillTypeBadge } from "../../../../../../../components/skill-type-badge";
import {
  draftFromLinks,
  moveItem,
  sameDraft,
  setEnabled,
  toggleAttach,
  type DraftLink,
} from "./helpers";
import { s } from "./styles";

export function SkillsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents");
  const toast = useToast();
  const skillsQ = useSkills();
  const linksQ = useAgentSkills(agent.id);
  const save = useSetAgentSkills();
  const [draft, setDraft] = React.useState<DraftLink[]>([]);
  const [filter, setFilter] = React.useState("");
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);

  const saved = React.useMemo(() => draftFromLinks(linksQ.data ?? []), [linksQ.data]);
  // Reset the draft whenever the server state (or the agent) changes.
  React.useEffect(() => setDraft(saved), [saved, agent.id]);

  if (skillsQ.isLoading || linksQ.isLoading) {
    return (
      <div style={s.wrap}>
        <Skeleton height={24} width={200} />
        <Skeleton height={180} />
      </div>
    );
  }
  if (skillsQ.isError || linksQ.isError) {
    return <ErrorState body={t("skills.loadError")} onRetry={() => void (skillsQ.refetch(), linksQ.refetch())} />;
  }

  const all = skillsQ.data ?? [];
  if (all.length === 0) {
    return (
      <div style={s.wrap}>
        <EmptyState icon="Sparkles" title={t("skills.emptyTitle")} body={t("skills.emptyBody")} />
        <div style={s.center}>
          <Link href="/skills" style={s.link}>
            {t("skills.emptyCta")} →
          </Link>
        </div>
      </div>
    );
  }

  const byId = new Map(all.map((sk) => [sk.id, sk]));
  const q = filter.trim().toLowerCase();
  const matches = (sk: SkillDetail) => !q || `${sk.name} ${sk.description}`.toLowerCase().includes(q);
  const attached = draft.filter((d) => byId.has(d.skill_id));
  const attachedIds = new Set(attached.map((d) => d.skill_id));
  const available = all.filter((sk) => !attachedIds.has(sk.id) && matches(sk));
  const activeCount = attached.filter((d) => d.enabled && byId.get(d.skill_id)!.enabled).length;
  const dirty = !sameDraft(draft, saved);

  const onSave = () =>
    save.mutate(
      { agentId: agent.id, skills: draft },
      { onSuccess: () => toast.success(t("skills.savedToast")) },
    );

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <Badge color="var(--accent-text)" bg="var(--accent-bg)">
          {t("skills.enabledCount", { linked: activeCount, total: all.length })}
        </Badge>
        <div style={s.filter}>
          <Icon.Search size={13} style={s.muted} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("skills.filterPlaceholder")}
            aria-label={t("skills.filterPlaceholder")}
            style={s.filterInput}
          />
        </div>
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>

      <div style={s.sectionLabel}>{t("skills.attached", { count: attached.length })}</div>
      {attached.length === 0 && <p style={s.empty}>{t("skills.noneAttached")}</p>}
      <ol style={s.list} data-testid="attached-skills">
        {attached.map((d, i) => {
          const sk = byId.get(d.skill_id)!;
          if (!matches(sk)) return null;
          return (
            <li
              key={d.skill_id}
              draggable
              onDragStart={() => setDragFrom(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragFrom != null) setDraft((cur) => moveItem(cur, dragFrom, i));
                setDragFrom(null);
              }}
              onDragEnd={() => setDragFrom(null)}
              style={s.row(true, d.enabled && sk.enabled, dragFrom === i)}
            >
              <span aria-label={t("skills.dragHandle", { name: sk.name })} style={s.grip}>
                <Icon.Menu size={14} />
              </span>
              <span className="mono tnum" style={s.index}>
                {i + 1}
              </span>
              <Checkbox
                checked
                onChange={() => setDraft((cur) => toggleAttach(cur, sk.id))}
                label={<span className="sr-only">{t("skills.attach", { name: sk.name })}</span>}
              />
              <SkillMeta skill={sk} globallyOffLabel={t("skills.globallyOff")} />
              <div style={s.arrows}>
                <button
                  type="button"
                  aria-label={t("skills.moveUp", { name: sk.name })}
                  disabled={i === 0}
                  onClick={() => setDraft((cur) => moveItem(cur, i, i - 1))}
                  style={s.arrowBtn}
                >
                  <Icon.ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  aria-label={t("skills.moveDown", { name: sk.name })}
                  disabled={i === attached.length - 1}
                  onClick={() => setDraft((cur) => moveItem(cur, i, i + 1))}
                  style={s.arrowBtn}
                >
                  <Icon.ArrowDown size={13} />
                </button>
              </div>
              <span aria-label={t("skills.enableForAgent", { name: sk.name })}>
                <Toggle
                  on={d.enabled}
                  onChange={(on) => setDraft((cur) => setEnabled(cur, sk.id, on))}
                  size={14}
                />
              </span>
            </li>
          );
        })}
      </ol>

      {available.length > 0 && (
        <>
          <div style={s.sectionLabel}>{t("skills.available", { count: available.length })}</div>
          <ul style={s.list} data-testid="available-skills">
            {available.map((sk) => (
              <li key={sk.id} style={s.row(false, false, false)}>
                <Checkbox
                  checked={false}
                  onChange={() => setDraft((cur) => toggleAttach(cur, sk.id))}
                  label={<span className="sr-only">{t("skills.attach", { name: sk.name })}</span>}
                />
                <SkillMeta skill={sk} globallyOffLabel={t("skills.globallyOff")} />
              </li>
            ))}
          </ul>
        </>
      )}

      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={onSave} disabled={!dirty || save.isPending}>
          {save.isPending ? t("skills.saving") : t("skills.save")}
        </Button>
        {dirty && <span style={s.muted}>{t("skills.unsaved")}</span>}
      </div>
    </div>
  );
}

function SkillMeta({ skill, globallyOffLabel }: { skill: SkillDetail; globallyOffLabel: string }) {
  return (
    <div style={s.meta}>
      <div style={s.metaTop}>
        <span className="mono" style={s.name}>
          {skill.name}
        </span>
        <SkillTypeBadge type={skill.type} />
        {!skill.enabled && <span style={s.off}>{globallyOffLabel}</span>}
      </div>
      <span style={s.description}>{skill.description}</span>
    </div>
  );
}
