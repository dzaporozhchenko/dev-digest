/* /skills — Skills page: searchable card grid, "Add skill" (create / import),
   click a card → side preview drawer. The DB is the source of truth. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { useSkills, useUpdateSkill } from "../../../../lib/hooks/skills";
import { SkillCard } from "../SkillCard";
import { SkillDrawer } from "../SkillDrawer";
import { SkillImportModal } from "../SkillImportModal";
import { filterSkills } from "./helpers";
import { s } from "./styles";

type Panel = { kind: "none" } | { kind: "view"; id: string } | { kind: "create" } | { kind: "import" };

export function SkillsView() {
  const t = useTranslations("skills");
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const update = useUpdateSkill();
  const [search, setSearch] = React.useState("");
  const [panel, setPanel] = React.useState<Panel>({ kind: "none" });

  const list = filterSkills(skills ?? [], search);
  const selected = panel.kind === "view" ? skills?.find((sk) => sk.id === panel.id) : undefined;
  const close = () => setPanel({ kind: "none" });

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbSkills") }]}>
      {panel.kind === "create" && (
        <SkillDrawer onClose={close} onCreated={(sk) => setPanel({ kind: "view", id: sk.id })} />
      )}
      {selected && <SkillDrawer skill={selected} onClose={close} />}
      {panel.kind === "import" && (
        <SkillImportModal onClose={close} onImported={(sk) => setPanel({ kind: "view", id: sk.id })} />
      )}

      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("page.heading")}</h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          <div style={s.search}>
            <Icon.Search size={13} style={s.searchIcon} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("page.searchPlaceholder")}
              aria-label={t("page.searchPlaceholder")}
              style={s.searchInput}
            />
          </div>
          <Dropdown
            width={250}
            align="right"
            trigger={
              <Button kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
                {t("page.addSkill")}
              </Button>
            }
            items={[
              { label: t("page.menu.create"), icon: "Edit", onClick: () => setPanel({ kind: "create" }) },
              { label: t("page.menu.import"), icon: "Upload", onClick: () => setPanel({ kind: "import" }) },
            ]}
          />
        </div>

        {isLoading && (
          <div style={s.grid}>
            <Skeleton height={140} />
            <Skeleton height={140} />
            <Skeleton height={140} />
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {!isLoading && !isError && (skills ?? []).length === 0 && (
          <EmptyState
            icon="Sparkles"
            title={t("page.empty.title")}
            body={t("page.empty.body")}
            cta={t("page.empty.cta")}
            onCta={() => setPanel({ kind: "create" })}
          />
        )}
        {!isLoading && !isError && (skills ?? []).length > 0 && list.length === 0 && (
          <p style={s.noMatch}>{t("page.noMatch", { query: search })}</p>
        )}
        {list.length > 0 && (
          <div style={s.grid}>
            {list.map((sk) => (
              <SkillCard
                key={sk.id}
                skill={sk}
                active={selected?.id === sk.id}
                onOpen={() => setPanel({ kind: "view", id: sk.id })}
                onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
