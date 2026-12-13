import { useTranslations } from "next-intl";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export interface TourRepoRef {
  fullName: string;
  defaultBranch: string;
}

/** "Open" link to the file on GitHub (new tab). */
export function OpenLink({ repo, path }: { repo: TourRepoRef; path: string }) {
  const t = useTranslations("onboarding");
  return (
    <a
      href={githubBlobUrl(repo.fullName, repo.defaultBranch, path)}
      target="_blank"
      rel="noopener"
      style={s.openLink}
    >
      {t("open")}
    </a>
  );
}
